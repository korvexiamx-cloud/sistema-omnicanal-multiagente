import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getAuth, runInternalSignup } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { getEnv } from "@/lib/env";
import {
  assessSignupRisk,
  isReviewable,
  normalizeWebsite,
  validateNewPassword,
  type RiskLevel,
  type SignupRequestInput,
} from "@/lib/signup-request";
import { seedOrganizationDefaults } from "@/server/auth/on-signup";
import { invalidateServiceStatus } from "@/server/auth/service-status-cache";
import { getOperator } from "@/lib/operator";
import { getTrialConfig } from "@/server/platform/trial-config";
import { sendSystemMail, systemMailConfigured } from "@/server/signup/system-mail";

/**
 * Alta de cuentas con aprobación del súper-admin.
 *
 *  1. La persona manda una SOLICITUD (sin cuenta ni organización: solo una fila en `signup_request`).
 *  2. Si hay correo del sistema, verifica su correo con un código de 6 dígitos.
 *  3. El súper-admin la revisa (con alertas automáticas) y la APRUEBA o RECHAZA.
 *  4. Al aprobar se genera un enlace de activación de un solo uso (solo se guarda su hash).
 *  5. La persona abre el enlace, elige su contraseña y ahí SÍ se crean usuario, organización y la prueba (7 días por defecto).
 */

/** Los días de la prueba y el tope de consumo los fija el súper-admin (`server/platform/trial-config.ts`; 7 por defecto). */
const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const ACTIVATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function pepper(): string {
  return getEnv().BETTER_AUTH_SECRET;
}

/** Hash con pepper: el código y el token nunca se guardan en claro. */
export function hashSecret(value: string): string {
  return createHmac("sha256", pepper()).update(value).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function hashIp(ip: string): string {
  return hashSecret(`ip:${ip}`).slice(0, 32);
}

function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function activationUrl(token: string): string {
  return `${getEnv().APP_BASE_URL.replace(/\/+$/, "")}/activar?token=${encodeURIComponent(token)}`;
}

export type SubmitResult = { requestId: string; needsVerification: boolean };

/**
 * Crea la solicitud. La respuesta es la misma exista o no ya una cuenta/solicitud con ese correo (no se puede usar el
 * formulario para averiguar qué correos están registrados).
 */
export async function submitSignupRequest(input: SignupRequestInput, ip: string): Promise<SubmitResult> {
  const db = getDb();
  const mailOn = systemMailConfigured();
  const email = input.email;

  const [existingUser] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);
  const open = await db
    .select({ id: schema.signupRequest.id, status: schema.signupRequest.status })
    .from(schema.signupRequest)
    .where(
      and(
        eq(schema.signupRequest.email, email),
        inArray(schema.signupRequest.status, ["pending_verification", "pending", "approved"])
      )
    )
    .limit(1);

  if (existingUser || open[0]) {
    // Mismo resultado para quien pregunta; lo único que se hace es reenviar el código si la solicitud sigue esperándolo.
    const waiting = open[0]?.status === "pending_verification" ? open[0] : null;
    if (waiting && mailOn) await issueVerificationCode(waiting.id, email);
    return { requestId: waiting?.id ?? newId("signupRequest"), needsVerification: mailOn };
  }

  const website = normalizeWebsite(input.website) ?? "";
  const { flags, level } = assessSignupRisk({
    email,
    businessName: input.businessName,
    businessKind: input.businessKind,
    website: input.website,
    description: input.description,
    emailVerified: mailOn ? undefined : false,
  });

  const id = newId("signupRequest");
  await db.insert(schema.signupRequest).values({
    id,
    businessName: input.businessName,
    ownerName: input.ownerName,
    email,
    phone: input.phone,
    businessKind: input.businessKind,
    website: website || null,
    description: input.description,
    status: mailOn ? "pending_verification" : "pending",
    riskFlags: flags,
    riskLevel: level,
    termsAcceptedAt: new Date(),
    ipHash: hashIp(ip),
  });
  if (mailOn) await issueVerificationCode(id, email);
  return { requestId: id, needsVerification: mailOn };
}

async function issueVerificationCode(id: string, email: string): Promise<void> {
  const code = newCode();
  await getDb()
    .update(schema.signupRequest)
    .set({
      verifyCodeHash: hashSecret(`code:${id}:${code}`),
      verifyCodeExpiresAt: new Date(Date.now() + CODE_TTL_MS),
      verifyAttempts: 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.signupRequest.id, id));
  await sendSystemMail({
    to: email,
    subject: `Tu código de verificación de ${getOperator().name}`,
    text: `Tu código es ${code}. Vence en 15 minutos.\n\nSi no pediste una cuenta, ignora este mensaje.`,
  });
}

export type VerifyResult = { ok: true } | { ok: false; message: string };

export async function verifySignupEmail(id: string, email: string, code: string): Promise<VerifyResult> {
  const db = getDb();
  const generic = { ok: false as const, message: "El código no es válido o ya venció. Pide uno nuevo." };
  const [row] = await db.select().from(schema.signupRequest).where(eq(schema.signupRequest.id, id)).limit(1);
  if (!row || row.email !== email.trim().toLowerCase() || row.status !== "pending_verification") return generic;
  if (!row.verifyCodeHash || !row.verifyCodeExpiresAt || row.verifyCodeExpiresAt.getTime() < Date.now()) return generic;
  if (row.verifyAttempts >= MAX_CODE_ATTEMPTS) {
    return { ok: false, message: "Demasiados intentos. Pide un código nuevo." };
  }
  await db
    .update(schema.signupRequest)
    .set({ verifyAttempts: sql`${schema.signupRequest.verifyAttempts} + 1` })
    .where(eq(schema.signupRequest.id, id));
  if (!safeEqualHex(row.verifyCodeHash, hashSecret(`code:${id}:${code.trim()}`))) return generic;

  const { flags, level } = assessSignupRisk({
    email: row.email,
    businessName: row.businessName,
    businessKind: row.businessKind,
    website: row.website ?? "",
    description: row.description,
    emailVerified: true,
  });
  await db
    .update(schema.signupRequest)
    .set({
      status: "pending",
      emailVerifiedAt: new Date(),
      verifyCodeHash: null,
      verifyCodeExpiresAt: null,
      riskFlags: flags,
      riskLevel: level,
      updatedAt: new Date(),
    })
    .where(eq(schema.signupRequest.id, id));
  return { ok: true };
}

/** Reenvía el código (misma respuesta exista o no la solicitud). */
export async function resendVerificationCode(id: string, email: string): Promise<void> {
  const [row] = await getDb().select().from(schema.signupRequest).where(eq(schema.signupRequest.id, id)).limit(1);
  if (!row || row.email !== email.trim().toLowerCase() || row.status !== "pending_verification") return;
  await issueVerificationCode(id, row.email);
}

/* ------------------------------ súper-admin ------------------------------ */

export type SignupRequestView = {
  id: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  businessKind: string;
  website: string | null;
  description: string;
  status: (typeof schema.signupRequest.$inferSelect)["status"];
  emailVerified: boolean;
  riskLevel: RiskLevel;
  riskFlags: string[];
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  organizationId: string | null;
};

function toView(r: typeof schema.signupRequest.$inferSelect): SignupRequestView {
  return {
    id: r.id,
    businessName: r.businessName,
    ownerName: r.ownerName,
    email: r.email,
    phone: r.phone,
    businessKind: r.businessKind,
    website: r.website,
    description: r.description,
    status: r.status,
    emailVerified: r.emailVerifiedAt != null,
    riskLevel: r.riskLevel,
    riskFlags: r.riskFlags,
    rejectionReason: r.rejectionReason,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
    organizationId: r.organizationId,
  };
}

export async function listSignupRequests(): Promise<SignupRequestView[]> {
  const rows = await getDb()
    .select()
    .from(schema.signupRequest)
    .where(sql`${schema.signupRequest.status} <> 'pending_verification'`)
    .orderBy(desc(schema.signupRequest.createdAt))
    .limit(300);
  return rows.map(toView);
}

export type ApproveResult =
  | { ok: true; activationUrl: string; emailed: boolean; expiresAt: string }
  | { ok: false; code: "not_found" | "not_reviewable"; message: string };

/** Aprueba (o vuelve a generar el enlace de una ya aprobada que no se activó). El token se muestra UNA vez. */
export async function approveSignupRequest(id: string, reviewer: string): Promise<ApproveResult> {
  const db = getDb();
  const [row] = await db.select().from(schema.signupRequest).where(eq(schema.signupRequest.id, id)).limit(1);
  if (!row) return { ok: false, code: "not_found", message: "No existe esa solicitud" };
  if (!isReviewable(row.status) && row.status !== "approved") {
    return { ok: false, code: "not_reviewable", message: "Esta solicitud ya no se puede aprobar" };
  }
  const token = newToken();
  const expires = new Date(Date.now() + ACTIVATION_TTL_MS);
  await db
    .update(schema.signupRequest)
    .set({
      status: "approved",
      activationTokenHash: hashSecret(`act:${token}`),
      activationExpiresAt: expires,
      reviewedBy: reviewer,
      reviewedAt: new Date(),
      rejectionReason: null,
      updatedAt: new Date(),
    })
    .where(eq(schema.signupRequest.id, id));
  const url = activationUrl(token);
  const { days: trialDays } = await getTrialConfig();
  const emailed = await sendSystemMail({
    to: row.email,
    subject: `Tu cuenta de ${getOperator().name} fue aprobada`,
    text: `Hola ${row.ownerName}, aprobamos la cuenta de ${row.businessName}.\n\nActívala y elige tu contraseña aquí (el enlace vence en 7 días y sirve una sola vez):\n${url}\n\nTu prueba de ${trialDays} días empieza al activarla.`,
  });
  return { ok: true, activationUrl: url, emailed, expiresAt: expires.toISOString() };
}

export async function rejectSignupRequest(
  id: string,
  reviewer: string,
  reason: string | null
): Promise<{ ok: boolean }> {
  const res = await getDb()
    .update(schema.signupRequest)
    .set({
      status: "rejected",
      rejectionReason: reason,
      reviewedBy: reviewer,
      reviewedAt: new Date(),
      activationTokenHash: null,
      activationExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.signupRequest.id, id), inArray(schema.signupRequest.status, ["pending", "approved"])))
    .returning({ id: schema.signupRequest.id });
  return { ok: res.length > 0 };
}

/* ------------------------------ activación ------------------------------ */

async function findByActivationToken(token: string) {
  if (!token || token.length < 20 || token.length > 200) return null;
  const [row] = await getDb()
    .select()
    .from(schema.signupRequest)
    .where(eq(schema.signupRequest.activationTokenHash, hashSecret(`act:${token}`)))
    .limit(1);
  if (!row || row.status !== "approved") return null;
  if (!row.activationExpiresAt || row.activationExpiresAt.getTime() < Date.now()) return null;
  return row;
}

export async function getActivationInfo(
  token: string
): Promise<{ businessName: string; ownerName: string; email: string; trialDays: number } | null> {
  const row = await findByActivationToken(token);
  if (!row) return null;
  const { days } = await getTrialConfig();
  return { businessName: row.businessName, ownerName: row.ownerName, email: row.email, trialDays: days };
}

export type ActivateResult =
  | { ok: true; email: string }
  | { ok: false; code: "invalid_token" | "weak_password" | "email_taken" | "failed"; message: string };

/** Crea usuario + organización con la prueba. El enlace se consume al empezar (un solo uso). */
export async function activateSignupRequest(token: string, password: string): Promise<ActivateResult> {
  const row = await findByActivationToken(token);
  if (!row) {
    return { ok: false, code: "invalid_token", message: "El enlace no es válido o ya venció. Pide uno nuevo." };
  }
  const weak = validateNewPassword(password, row.email);
  if (weak) return { ok: false, code: "weak_password", message: weak };

  const db = getDb();
  // Se reclama la solicitud ANTES de crear nada: dos aperturas simultáneas del mismo enlace no crean dos cuentas.
  const claimed = await db
    .update(schema.signupRequest)
    .set({ status: "activated", activationTokenHash: null, activationExpiresAt: null, updatedAt: new Date() })
    .where(and(eq(schema.signupRequest.id, row.id), eq(schema.signupRequest.status, "approved")))
    .returning({ id: schema.signupRequest.id });
  if (claimed.length === 0) {
    return { ok: false, code: "invalid_token", message: "El enlace ya se usó. Inicia sesión con tu correo." };
  }

  const release = async () => {
    await db
      .update(schema.signupRequest)
      .set({
        status: "approved",
        activationTokenHash: hashSecret(`act:${token}`),
        activationExpiresAt: row.activationExpiresAt,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.signupRequest.id, row.id), eq(schema.signupRequest.status, "activated")));
  };

  let userId: string;
  try {
    const result = await runInternalSignup(() =>
      getAuth().api.signUpEmail({ body: { name: row.ownerName, email: row.email, password } })
    );
    userId = result.user.id;
  } catch (err) {
    await release();
    const message = err instanceof Error ? err.message : "";
    if (/exist/i.test(message)) {
      return { ok: false, code: "email_taken", message: "Ya existe una cuenta con ese correo. Inicia sesión." };
    }
    return { ok: false, code: "failed", message: "No se pudo crear la cuenta. Intenta de nuevo." };
  }

  const organizationId = newId("organization");
  const { days: trialDays } = await getTrialConfig();
  const trialEnds = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000);
  try {
    await db.transaction(async (tx) => {
      await tx.insert(schema.organization).values({
        id: organizationId,
        name: row.businessName,
        // Prueba de autoservicio: un solo usuario y una ubicación hasta que elija plan; sin Laboratorio (gasta tokens).
        billingCycle: "dias",
        nextPaymentDueAt: trialEnds,
        billingNotes: `Prueba de ${trialDays} días (autoservicio). Solicitud ${row.id}.`,
        // el operador controla la IA y la voz al 100%: nacen con las del operador (`lib/ai-source.ts`) y lo que consuman se suma a la
        // mensualidad (`server/ai/usage-charge.ts`). El cliente no elige ni carga llaves.
        aiSource: "operator",
        voiceSource: "operator",
        maxUsers: 1,
        maxLocations: 1,
        labEnabled: false,
      });
      await tx.insert(schema.member).values({
        id: newId("member"),
        organizationId,
        userId,
        role: "owner",
      });
      await seedOrganizationDefaults(tx, organizationId);
      await tx
        .update(schema.signupRequest)
        .set({ organizationId })
        .where(eq(schema.signupRequest.id, row.id));
    });
  } catch (err) {
    console.error("[signup] falló la creación de la organización:", err);
    // Se borra el usuario recién creado (sus cuentas y sesiones caen en cascada) para que el enlace pueda reintentarse.
    await db.delete(schema.user).where(eq(schema.user.id, userId)).catch(() => undefined);
    await release();
    return { ok: false, code: "failed", message: `No se pudo terminar la activación. Avísale a ${getOperator().shortName}.` };
  }
  invalidateServiceStatus(organizationId);
  return { ok: true, email: row.email };
}
