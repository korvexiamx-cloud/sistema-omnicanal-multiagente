import { rm } from "node:fs/promises";
import path from "node:path";
import { invalidateServiceStatus } from "@/server/auth/service-status-cache";
import { isPlanLocked, isTrialAccount } from "@/lib/trial";
import { getPlatform } from "@/lib/platform-mode";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { getAuth, runInternalSignup } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { isSuperAdminEmail } from "@/lib/superadmin";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { seedOrganizationDefaults } from "@/server/auth/on-signup";
import { getBranding, saveBranding } from "@/server/branding";
import { getAiKeyMode } from "@/server/ai/credentials";
import { getFishApiKeyByOrg } from "@/server/ai/fish-credentials";
import { ensureMemberProfiles } from "@/server/agenda/resources";

/**
 * Alta y listado de organizaciones-cliente (multi-tenant).
 *
 * Cada organización queda tan aislada como la primera de la instancia: mismo
 * esquema, mismo `scoped()` en cada tabla, su propio WhatsApp/agente/pipeline.
 * Lo único especial de esta ruta es que la crea un súper-admin de INSTANCIA
 * para OTRO usuario, en vez de crearla el propio usuario al registrarse.
 */

type ServiceStatus = "active" | "suspended";
type BillingCycle = "semanal" | "mensual" | "anual" | "dias" | "vitalicio";

export type ClientOrganization = {
  id: string;
  name: string;
  createdAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  /** Nombre de marca que el cliente (o el súper-admin) fijó en Ajustes → Marca; NULL = nunca se asignó. */
  brandName: string | null;
  status: ServiceStatus;
  suspendedAt: string | null;
  suspendedReason: string | null;
  planAmountCents: number | null;
  planCurrency: string | null;
  billingCycle: BillingCycle | null;
  nextPaymentDueAt: string | null;
  lastPaymentAt: string | null;
  billingNotes: string | null;
  /** Artículo del catálogo al que está ligado el cobro; NULL = precio personalizado. */
  planCatalogItemId: string | null;
  /** NULL = hereda todos los canales que la instancia tenga encendidos. */
  enabledChannels: string[] | null;
  /** Giro que le fijó el administrador (id de `lib/business-types.ts`); NULL = genérico. */
  businessType: string | null;
  /** ¿Tiene el Laboratorio de pruebas del agente? */
  labEnabled: boolean;
  /** ¿Ve la conexión de WhatsApp? */
  whatsappEnabled: boolean;
  /** ¿Ve la pestaña Proveedor de IA (su propia API key)? */
  aiSettingsEnabled: boolean;
  aiKeyMode: "own" | "operator";
  /** Quién paga la IA y la voz según lo que eligió el negocio; NULL = negocio de siempre (sin elección). */
  aiSource: "pendiente" | "own" | "operator" | null;
  voiceSource: "pendiente" | "own" | "operator" | null;
  /** ¿el operador ya cargó la API de IA / de Fish Audio de este cliente? (nunca se expone la key) */
  aiKeyConfigured: boolean;
  fishKeyConfigured: boolean;
  /** Multiplicador de la API de IA (>= 1); solo cuenta si la key es del operador. */
  aiCostMultiplier: number;
  /** Multiplicador de la voz de Fish Audio (>= 1); solo cuenta si el operador cargó la key de Fish. */
  voiceCostMultiplier: number;
  /** Última actividad de sesión del dueño (aprox. de "último ingreso"); null si nunca entró. */
  lastLoginAt: string | null;
  /** Tope de cuentas de equipo; NULL = sin límite. */
  maxUsers: number | null;
  /** Cuántas cuentas de equipo tiene ahora mismo (para comparar contra `maxUsers`). */
  currentUserCount: number;
  /** Tope de sucursales; NULL = sin límite. */
  maxLocations: number | null;
  /** Cuántas sucursales tiene ahora mismo. */
  currentLocationCount: number;
  /** Cuántos agentes de IA puede tener (el principal cuenta). Nunca menos de 1; por defecto 1. */
  maxAgents: number;
  /** Cuántos agentes tiene ahora mismo. */
  currentAgentCount: number;
  /** Bytes de adjuntos (fotos, audios, videos, documentos) de la organización. Los chats no cuentan. */
  storageBytes: number;
  /** Cuántos adjuntos tiene. */
  mediaCount: number;
};

/** Nombre de marca guardado a propósito en `metadata.branding.name`; null si nunca se fijó. */
function explicitBrandName(metadata: string | null): string | null {
  if (!metadata) return null;
  try {
    const name = (JSON.parse(metadata) as { branding?: { name?: unknown } })?.branding?.name;
    return typeof name === "string" && name.trim() ? name.trim() : null;
  } catch {
    return null;
  }
}

/** Fija el nombre de marca de un cliente (la misma fuente que su Ajustes → Marca, así ambos lados se mantienen al día). */
export async function updateClientBrandName(organizationId: string, name: string): Promise<void> {
  const actual = await getBranding(organizationId);
  await saveBranding(organizationId, { ...actual, name });
}

/** Organizaciones-cliente de la instancia, más reciente primero. */
export async function listClientOrganizations(): Promise<ClientOrganization[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.organization.id,
      name: schema.organization.name,
      createdAt: schema.organization.createdAt,
      ownerName: schema.user.name,
      ownerUserId: schema.user.id,
      ownerEmail: schema.user.email,
      metadata: schema.organization.metadata,
      status: schema.organization.status,
      suspendedAt: schema.organization.suspendedAt,
      suspendedReason: schema.organization.suspendedReason,
      planAmountCents: schema.organization.planAmountCents,
      planCurrency: schema.organization.planCurrency,
      billingCycle: schema.organization.billingCycle,
      nextPaymentDueAt: schema.organization.nextPaymentDueAt,
      lastPaymentAt: schema.organization.lastPaymentAt,
      billingNotes: schema.organization.billingNotes,
      planCatalogItemId: schema.organization.planCatalogItemId,
      enabledChannels: schema.organization.enabledChannels,
      businessType: schema.organization.businessType,
      labEnabled: schema.organization.labEnabled,
      whatsappEnabled: schema.organization.whatsappEnabled,
      aiSettingsEnabled: schema.organization.aiSettingsEnabled,
      aiSource: schema.organization.aiSource,
      voiceSource: schema.organization.voiceSource,
      aiCostMultiplier: schema.organization.aiCostMultiplier,
      voiceCostMultiplier: schema.organization.voiceCostMultiplier,
      maxUsers: schema.organization.maxUsers,
      maxLocations: schema.organization.maxLocations,
      maxAgents: schema.organization.maxAgents,
    })
    .from(schema.organization)
    // Solo el owner: sin este filtro, las cuentas de equipo (ej. "viajes2")
    // también entraban al join y la fila que ganaba era la última en llegar,
    // así que el "email principal" mostraba a un compañero en vez del dueño.
    .leftJoin(
      schema.member,
      and(
        eq(schema.member.organizationId, schema.organization.id),
        eq(schema.member.role, "owner")
      )
    )
    .leftJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .orderBy(desc(schema.organization.createdAt));

  const ownerIds = [...new Set(rows.map((r) => r.ownerUserId).filter((v): v is string => !!v))];
  const lastSeen = new Map<string, Date>();
  if (ownerIds.length > 0) {
    const sessions = await db
      .select({ userId: schema.session.userId, last: sql<Date>`max(${schema.session.updatedAt})` })
      .from(schema.session)
      .where(inArray(schema.session.userId, ownerIds))
      .groupBy(schema.session.userId);
    for (const r of sessions) lastSeen.set(r.userId, new Date(r.last));
  }

  const memberCounts = await db
    .select({ organizationId: schema.member.organizationId, total: count() })
    .from(schema.member)
    .groupBy(schema.member.organizationId);
  const userCountByOrg = new Map(memberCounts.map((r) => [r.organizationId, r.total]));

  const locationCounts = await db
    .select({ organizationId: schema.agendaLocation.organizationId, total: count() })
    .from(schema.agendaLocation)
    .groupBy(schema.agendaLocation.organizationId);
  const locationCountByOrg = new Map(locationCounts.map((r) => [r.organizationId, r.total]));

  const agentCounts = await db
    .select({ organizationId: schema.agentProfile.organizationId, total: count() })
    .from(schema.agentProfile)
    .groupBy(schema.agentProfile.organizationId);
  const agentCountByOrg = new Map(agentCounts.map((r) => [r.organizationId, r.total]));

  const mediaTotals = await db
    .select({
      organizationId: schema.mediaAsset.organizationId,
      bytes: sql<string>`coalesce(sum(${schema.mediaAsset.fileSize}), 0)`,
      total: count(),
    })
    .from(schema.mediaAsset)
    .groupBy(schema.mediaAsset.organizationId);
  const mediaByOrg = new Map(mediaTotals.map((r) => [r.organizationId, r]));

  const keyRows = await db
    .select({ organizationId: schema.aiCredentials.organizationId, providedBy: schema.aiCredentials.providedBy })
    .from(schema.aiCredentials);
  const keyModeByOrg = new Map(keyRows.map((k) => [k.organizationId, k.providedBy === "client" ? ("own" as const) : ("operator" as const)]));

  const fishRows = await db.select({ organizationId: schema.fishCredentials.organizationId }).from(schema.fishCredentials);
  const aiKeyOrgs = new Set(keyRows.map((k) => k.organizationId));
  const fishKeyOrgs = new Set(fishRows.map((f) => f.organizationId));

  const byOrg = new Map<string, ClientOrganization>();
  for (const r of rows) {
    if (byOrg.has(r.id)) continue;
    byOrg.set(r.id, {
      id: r.id,
      name: r.name,
      createdAt: r.createdAt.toISOString(),
      ownerName: r.ownerName,
      ownerEmail: r.ownerEmail,
      brandName: explicitBrandName(r.metadata),
      status: r.status,
      suspendedAt: r.suspendedAt?.toISOString() ?? null,
      suspendedReason: r.suspendedReason,
      planAmountCents: r.planAmountCents,
      planCurrency: r.planCurrency,
      billingCycle: r.billingCycle,
      nextPaymentDueAt: r.nextPaymentDueAt?.toISOString() ?? null,
      lastPaymentAt: r.lastPaymentAt?.toISOString() ?? null,
      billingNotes: r.billingNotes,
      planCatalogItemId: r.planCatalogItemId,
      enabledChannels: r.enabledChannels,
      businessType: r.businessType,
      labEnabled: r.labEnabled,
      whatsappEnabled: r.whatsappEnabled,
      aiSettingsEnabled: r.aiSettingsEnabled,
      aiKeyMode: r.aiSource === "own" ? "own" : r.aiSource === "operator" ? "operator" : (keyModeByOrg.get(r.id) ?? "operator"),
      aiSource: r.aiSource,
      voiceSource: r.voiceSource,
      aiKeyConfigured: aiKeyOrgs.has(r.id),
      fishKeyConfigured: fishKeyOrgs.has(r.id),
      aiCostMultiplier: r.aiCostMultiplier,
      voiceCostMultiplier: r.voiceCostMultiplier,
      lastLoginAt: r.ownerUserId ? (lastSeen.get(r.ownerUserId)?.toISOString() ?? null) : null,
      maxUsers: r.maxUsers,
      currentUserCount: userCountByOrg.get(r.id) ?? 0,
      maxLocations: r.maxLocations,
      currentLocationCount: locationCountByOrg.get(r.id) ?? 0,
      maxAgents: r.maxAgents,
      currentAgentCount: agentCountByOrg.get(r.id) ?? 0,
      storageBytes: Number(mediaByOrg.get(r.id)?.bytes ?? 0),
      mediaCount: mediaByOrg.get(r.id)?.total ?? 0,
    });
  }
  return Array.from(byOrg.values());
}

/**
 * Chequeo barato para el gate de sesión (`requireSession`): solo lo que hace
 * falta para decidir si se corta el acceso, no el objeto completo de
 * facturación.
 */
export async function getOrganizationServiceStatus(
  organizationId: string
): Promise<{ status: ServiceStatus; suspendedReason: string | null; planLocked: boolean } | null> {
  const db = getDb();
  const rows = await db
    .select({
      status: schema.organization.status,
      suspendedReason: schema.organization.suspendedReason,
      planCatalogItemId: schema.organization.planCatalogItemId,
      billingCycle: schema.organization.billingCycle,
      planAmountCents: schema.organization.planAmountCents,
      nextPaymentDueAt: schema.organization.nextPaymentDueAt,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    status: row.status,
    suspendedReason: row.suspendedReason,
    // Sin plan (ni del catálogo, ni ciclo, ni monto) o con la prueba de autoservicio vencida
    // (`lib/trial.ts`): el CRM queda bloqueado salvo "Mi plan" y el agente en pausa hasta que se pague.
    // Instancia dedicada sin facturación (PLATFORM_BILLING=off): nadie queda bloqueado por plan.
    planLocked: getPlatform().billing && isPlanLocked(row),
  };
}

/** Pausa el servicio: corta el login y el agente deja de responder (falta de pago). */
export async function suspendClientOrganization(
  organizationId: string,
  reason: string | null
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.organization)
    .set({ status: "suspended", suspendedAt: new Date(), suspendedReason: reason })
    .where(eq(schema.organization.id, organizationId));
  invalidateServiceStatus(organizationId);
}

/** Reactiva el servicio de una organización previamente suspendida. */
export async function reactivateClientOrganization(
  organizationId: string
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.organization)
    .set({ status: "active", suspendedAt: null, suspendedReason: null })
    .where(eq(schema.organization.id, organizationId));
  invalidateServiceStatus(organizationId);
}

export type UpdateBillingInput = {
  planAmountCents: number | null;
  planCurrency: string | null;
  billingCycle: BillingCycle | null;
  nextPaymentDueAt: string | null;
  billingNotes: string | null;
  /** Si viene, el monto y la moneda salen del plan (mandan sobre los de arriba). Se guarda en `planCatalogItemId`. */
  planCatalogItemId?: string | null;
};

/** Guarda cómo y cuánto le cobral operador a este cliente — no toca el estado del servicio. */
export async function updateClientBilling(
  organizationId: string,
  input: UpdateBillingInput
): Promise<{ ok: true } | { ok: false; message: string }> {
  const db = getDb();
  let amount = input.planAmountCents;
  let currency = input.planCurrency;
  // Ligado a un plan del catálogo: el precio lo pone el catálogo, no lo que
  // mande el navegador — así el cobro nunca contradice al plan elegido.
  if (input.planCatalogItemId) {
    const rows = await db
      .select({ priceCents: schema.billingPlan.priceCents, currency: schema.billingPlan.currency })
      .from(schema.billingPlan)
      .where(eq(schema.billingPlan.id, input.planCatalogItemId))
      .limit(1);
    const item = rows[0];
    if (!item) {
      return { ok: false, message: "Ese plan ya no existe" };
    }
    amount = item.priceCents;
    currency = item.currency;
  }
  await db
    .update(schema.organization)
    .set({
      planCatalogItemId: input.planCatalogItemId ?? null,
      planAmountCents: amount,
      planCurrency: currency,
      billingCycle: input.billingCycle,
      // Vitalicio nunca vence: sin fecha de cobro no hay "pago vencido".
      nextPaymentDueAt:
        input.billingCycle !== "vitalicio" && input.nextPaymentDueAt
          ? new Date(input.nextPaymentDueAt)
          : null,
      billingNotes: input.billingNotes,
    })
    .where(eq(schema.organization.id, organizationId));
  invalidateServiceStatus(organizationId);
  return { ok: true };
}

/**
 * Registra un pago recibido: mueve `lastPaymentAt` a ahora y opcionalmente
 * empuja la próxima fecha de cobro — no reactiva sola una organización
 * suspendida, eso es una decisión aparte del súper-admin.
 */
export async function markClientPaid(
  organizationId: string,
  nextPaymentDueAt: string | null,
  opts: {
    method?: string | null;
    notes?: string | null;
    /**
     * Llave de idempotencia (p. ej. la referencia del cobro en Stripe). Se guarda
     * en `client_payment.reference` con índice único parcial por organización:
     * repetir la misma llave devuelve el MISMO folio sin registrar otro pago ni
     * volver a mover el vencimiento.
     */
    idempotencyKey?: string | null;
  } = {}
): Promise<{ folio: number | null; duplicate: boolean }> {
  const db = getDb();
  const key = opts.idempotencyKey?.trim() || null;
  const existingByKey = async (): Promise<{ folio: number | null } | null> => {
    if (!key) return null;
    const [row] = await db
      .select({ folio: schema.clientPayment.folio })
      .from(schema.clientPayment)
      .where(
        and(
          eq(schema.clientPayment.organizationId, organizationId),
          eq(schema.clientPayment.reference, key)
        )
      )
      .limit(1);
    return row ?? null;
  };
  const already = await existingByKey();
  if (already) return { folio: already.folio, duplicate: true };
  const [org] = await db
    .select({
      planAmountCents: schema.organization.planAmountCents,
      planCurrency: schema.organization.planCurrency,
      planCatalogItemId: schema.organization.planCatalogItemId,
      nextPaymentDueAt: schema.organization.nextPaymentDueAt,
      billingCycle: schema.organization.billingCycle,
      createdAt: schema.organization.createdAt,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const now = new Date();
  const newDue = org?.billingCycle !== "vitalicio" && nextPaymentDueAt ? new Date(nextPaymentDueAt) : null;

  let folio: number | null = null;
  // Sin monto de plan no hay nada que comprobar: se actualizan las fechas y
  // listo (el estado de cuenta sale sin ese pago).
  if (org && org.planAmountCents !== null && org.planAmountCents > 0) {
    let planName: string | null = null;
    if (org.planCatalogItemId) {
      const [item] = await db
        .select({ name: schema.billingPlan.name })
        .from(schema.billingPlan)
        .where(eq(schema.billingPlan.id, org.planCatalogItemId))
        .limit(1);
      planName = item?.name ?? null;
    }
    const inserted = await db
      .insert(schema.clientPayment)
      .values({
        id: newId("clientPayment"),
        organizationId,
        amountCents: org.planAmountCents,
        currency: org.planCurrency ?? "MXN",
        planName,
        method: opts.method?.trim() || null,
        periodFrom: org.nextPaymentDueAt ?? now,
        periodTo: newDue ?? org.nextPaymentDueAt ?? null,
        notes: opts.notes?.trim() || null,
        reference: key,
        paidAt: now,
      })
      // Dos llamadas simultáneas con la misma llave: el índice único parcial
      // deja pasar a una sola; la otra cae aquí y devuelve el folio de la primera.
      .onConflictDoNothing({
        target: [schema.clientPayment.organizationId, schema.clientPayment.reference],
        where: sql`${schema.clientPayment.reference} is not null`,
      })
      .returning({ folio: schema.clientPayment.folio });
    if (inserted.length === 0) {
      const winner = await existingByKey();
      if (winner) return { folio: winner.folio, duplicate: true };
    }
    folio = inserted[0]?.folio ?? null;
  }

  await db
    .update(schema.organization)
    .set({
      lastPaymentAt: now,
      ...(newDue ? { nextPaymentDueAt: newDue } : {}),
    })
    .where(eq(schema.organization.id, organizationId));
  invalidateServiceStatus(organizationId);
  return { folio, duplicate: false };
}

type CreateClientInput = {
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword: string;
};

type CreateClientResult =
  | { ok: true; organizationId: string; userId: string }
  | { ok: false; code: "duplicate_email" | "signup_failed"; message: string };

/**
 * Crea una organización-cliente nueva con su propio usuario "owner", aislada
 * de todas las demás: su propio pipeline, su propio perfil de agente, y sin
 * acceso a ningún dato de otra organización (lo garantiza `scoped()` en cada
 * tabla, no esta función).
 */
export async function createClientOrganization(
  input: CreateClientInput
): Promise<CreateClientResult> {
  const auth = getAuth();
  let userId: string;
  try {
    const result = await runInternalSignup(() =>
      auth.api.signUpEmail({
        body: {
          name: input.ownerName,
          email: input.ownerEmail,
          password: input.ownerPassword,
        },
      })
    );
    userId = result.user.id;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "No se pudo crear la cuenta";
    if (/exist/i.test(message)) {
      return {
        ok: false,
        code: "duplicate_email",
        message: "Ya existe una cuenta con ese correo",
      };
    }
    return { ok: false, code: "signup_failed", message };
  }

  const db = getDb();
  const organizationId = newId("organization");
  await db.transaction(async (tx) => {
    await tx.insert(schema.organization).values({
      id: organizationId,
      name: input.businessName,
    });
    await tx.insert(schema.member).values({
      id: newId("member"),
      organizationId,
      userId,
      role: "owner",
    });
    await seedOrganizationDefaults(tx, organizationId);
  });

  return { ok: true, organizationId, userId };
}

/**
 * Qué canales puede usar esta organización (Ajustes → Clientes). `null`
 * vuelve a heredar todo lo que la instancia tenga encendido. WhatsApp no se
 * guarda aquí: siempre está disponible (ver `server/channels/enabled.ts`).
 */
export async function updateClientChannels(
  organizationId: string,
  channels: string[] | null
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.organization)
    .set({ enabledChannels: channels })
    .where(eq(schema.organization.id, organizationId));
}

/** Enciende o apaga el Laboratorio de un cliente (Ajustes → Clientes). */
export async function updateClientLab(organizationId: string, enabled: boolean): Promise<void> {
  const db = getDb();
  await db
    .update(schema.organization)
    .set({ labEnabled: enabled })
    .where(eq(schema.organization.id, organizationId));
}

/**
 * Multiplicador de la API de IA de un cliente (su ganancia sobre el costo cuando
 * la key es del operador). Nunca menor a 1: por debajo se rechaza.
 */
export async function updateClientAiCostMultiplier(organizationId: string, multiplier: number): Promise<void> {
  if (!Number.isFinite(multiplier) || multiplier < 1) throw new Error("El multiplicador no puede ser menor a 1");
  await getDb()
    .update(schema.organization)
    .set({ aiCostMultiplier: Math.round(multiplier * 100) / 100 })
    .where(eq(schema.organization.id, organizationId));
}

/** Multiplicador efectivo para lo que VE el cliente: solo aplica si la API es del operador; si es suya, 1. */
export async function getEffectiveAiMultiplier(organizationId: string): Promise<number> {
  if ((await getAiKeyMode(organizationId)) !== "operator") return 1;
  const [row] = await getDb()
    .select({ m: schema.organization.aiCostMultiplier })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return Math.max(1, row?.m ?? 1);
}

/** Multiplicador de la voz de Fish Audio de un cliente; mismas reglas que el de la API de IA (nunca menor a 1). */
export async function updateClientVoiceCostMultiplier(organizationId: string, multiplier: number): Promise<void> {
  if (!Number.isFinite(multiplier) || multiplier < 1) throw new Error("El multiplicador no puede ser menor a 1");
  await getDb()
    .update(schema.organization)
    .set({ voiceCostMultiplier: Math.round(multiplier * 100) / 100 })
    .where(eq(schema.organization.id, organizationId));
}

/** Multiplicador de voz que VE el cliente: solo aplica si el operador le cargó la key de Fish; si no, 1. */
export async function getEffectiveVoiceMultiplier(organizationId: string): Promise<number> {
  if (!(await getFishApiKeyByOrg(organizationId))) return 1;
  const [row] = await getDb()
    .select({ m: schema.organization.voiceCostMultiplier })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return Math.max(1, row?.m ?? 1);
}

/** Muestra u oculta WhatsApp y/o la pestaña Proveedor de IA de un cliente (cuentas de demostración). */
export async function updateClientVisibility(
  organizationId: string,
  flags: { whatsappEnabled?: boolean; aiSettingsEnabled?: boolean }
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.organization)
    .set(flags)
    .where(eq(schema.organization.id, organizationId));
}

/** Tope de sucursales que puede tener este cliente; `null` = sin límite. */
export async function updateClientMaxLocations(
  organizationId: string,
  maxLocations: number | null
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .update(schema.organization)
    .set({ maxLocations })
    .where(eq(schema.organization.id, organizationId))
    .returning({ id: schema.organization.id });
  return rows.length > 0;
}

/**
 * Cuántos agentes de IA puede tener este cliente (el principal cuenta). Nunca menos de 1: el valor se sube a 1 si
 * llega algo menor. Si ya tiene más de los que se le dejan, los que existen se conservan (solo no puede crear más).
 */
export async function updateClientMaxAgents(organizationId: string, maxAgents: number): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .update(schema.organization)
    .set({ maxAgents: Math.max(1, Math.floor(maxAgents)) })
    .where(eq(schema.organization.id, organizationId))
    .returning({ id: schema.organization.id });
  return rows.length > 0;
}

/** Tope de ubicaciones que el súper-admin le dio a esta organización; `null` = sin límite. */
export async function getOrganizationMaxLocations(organizationId: string): Promise<number | null> {
  const [org] = await getDb()
    .select({ maxLocations: schema.organization.maxLocations })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return org?.maxLocations ?? null;
}

/** ¿Puede esta organización dar de alta una sucursal más? `null` = sin límite. */
export async function canAddOrganizationLocation(
  organizationId: string
): Promise<{ allowed: true } | { allowed: false; maxLocations: number; currentCount: number }> {
  const db = getDb();
  const [org] = await db
    .select({ maxLocations: schema.organization.maxLocations })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!org || org.maxLocations === null) return { allowed: true };

  const [row] = await db
    .select({ total: count() })
    .from(schema.agendaLocation)
    .where(eq(schema.agendaLocation.organizationId, organizationId));
  const currentCount = row?.total ?? 0;
  if (currentCount >= org.maxLocations) {
    return { allowed: false, maxLocations: org.maxLocations, currentCount };
  }
  return { allowed: true };
}

/** Tope de cuentas de equipo que puede tener este cliente; `null` = sin límite. */
export async function updateClientMaxUsers(
  organizationId: string,
  maxUsers: number | null
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.organization)
    .set({ maxUsers })
    .where(eq(schema.organization.id, organizationId));
}

/**
 * ¿Puede esta organización dar de alta una cuenta de equipo más? `null` en
 * `maxUsers` es sin límite. La usa `POST /api/settings/team` antes de crear
 * la cuenta — el conteo cuenta TODOS los miembros (owner incluido), igual que
 * la lista de equipo que ve el cliente.
 */
async function canAddOrganizationMember(
  organizationId: string
): Promise<{ allowed: true } | { allowed: false; maxUsers: number; currentCount: number }> {
  const db = getDb();
  const [org] = await db
    .select({ maxUsers: schema.organization.maxUsers })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!org || org.maxUsers === null) return { allowed: true };

  const [row] = await db
    .select({ total: count() })
    .from(schema.member)
    .where(eq(schema.member.organizationId, organizationId));
  const currentCount = row?.total ?? 0;
  if (currentCount >= org.maxUsers) {
    return { allowed: false, maxUsers: org.maxUsers, currentCount };
  }
  return { allowed: true };
}

export type BillingPlan = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  billingCycle: BillingCycle | null;
  /** Días de duración (ciclo "dias", p. ej. una prueba); NULL en los demás ciclos. */
  durationDays: number | null;
  maxUsers: number | null;
  maxLocations: number | null;
  /** Agentes de IA que incluye el plan (mínimo 1). */
  maxAgents: number;
  /** Cuántos clientes tienen este plan ligado ahora mismo. */
  clientCount: number;
};

/**
 * Planes a los que se puede ligar el cobro de un cliente: los que el
 * súper-admin dio de alta en Clientes → Planes.
 */
export async function listBillingPlans(adminOrganizationId: string): Promise<BillingPlan[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.billingPlan)
    .where(eq(schema.billingPlan.organizationId, adminOrganizationId))
    .orderBy(asc(schema.billingPlan.priceCents), asc(schema.billingPlan.name));
  const used = rows.length
    ? await db
        .select({ planId: schema.organization.planCatalogItemId, total: count() })
        .from(schema.organization)
        .where(inArray(schema.organization.planCatalogItemId, rows.map((r) => r.id)))
        .groupBy(schema.organization.planCatalogItemId)
    : [];
  const usedByPlan = new Map(used.map((u) => [u.planId, u.total]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    priceCents: r.priceCents,
    currency: r.currency,
    billingCycle: r.billingCycle,
    durationDays: r.durationDays,
    maxUsers: r.maxUsers,
    maxLocations: r.maxLocations,
    maxAgents: r.maxAgents,
    clientCount: usedByPlan.get(r.id) ?? 0,
  }));
}

export type BillingPlanInput = {
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  billingCycle: BillingCycle | null;
  durationDays: number | null;
  maxUsers: number | null;
  maxLocations: number | null;
  /** Agentes de IA del plan; ausente = 1 al crear y «no se toca» al editar. */
  maxAgents?: number;
};

export async function createBillingPlan(
  adminOrganizationId: string,
  input: BillingPlanInput
): Promise<string> {
  const id = newId("billingPlan");
  await getDb()
    .insert(schema.billingPlan)
    .values({ id, organizationId: adminOrganizationId, ...input });
  return id;
}

export async function updateBillingPlan(
  adminOrganizationId: string,
  id: string,
  input: BillingPlanInput
): Promise<boolean> {
  const updated = await getDb()
    .update(schema.billingPlan)
    .set(input)
    .where(
      and(
        eq(schema.billingPlan.id, id),
        eq(schema.billingPlan.organizationId, adminOrganizationId)
      )
    )
    .returning({ id: schema.billingPlan.id });
  return updated.length > 0;
}

/**
 * Borra un plan. Los clientes que lo tenían conservan monto, ciclo y topes
 * (ya están copiados en su organización): solo pasan a "precio personalizado".
 */
export async function deleteBillingPlan(
  adminOrganizationId: string,
  id: string
): Promise<boolean> {
  const db = getDb();
  const done = await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(schema.billingPlan)
      .where(
        and(
          eq(schema.billingPlan.id, id),
          eq(schema.billingPlan.organizationId, adminOrganizationId)
        )
      )
      .returning({ id: schema.billingPlan.id });
    if (deleted.length === 0) return false;
    await tx
      .update(schema.organization)
      .set({ planCatalogItemId: null })
      .where(eq(schema.organization.planCatalogItemId, id));
    return true;
  });
  // Un plan borrado puede dejar a clientes sin plan: el bloqueo se recalcula ya.
  if (done) invalidateServiceStatus();
  return done;
}

type OrganizationBillingStatus = {
  organizationName: string;
  serviceStatus: ServiceStatus;
  /** Sin plan o prueba vencida: todo el CRM bloqueado salvo «Mi plan»; el agente en pausa. */
  planLocked: boolean;
  /** Cuenta en prueba de autoservicio (ciclo «días», sin plan ni monto): Mi plan pide elegir un plan. */
  isTrial: boolean;
  suspendedReason: string | null;
  planId: string | null;
  planName: string | null;
  planAmountCents: number | null;
  planCurrency: string | null;
  billingCycle: BillingCycle | null;
  nextPaymentDueAt: string | null;
  lastPaymentAt: string | null;
  /** Días para el próximo pago (negativo = vencido); null si no hay fecha. */
  daysLeft: number | null;
  users: { current: number; max: number | null };
  locations: { current: number; max: number | null };
  /** Agentes de IA: cuántos tiene y cuántos le deja su plan (nunca menos de 1). */
  agents: { current: number; max: number };
  payments: { folio: number; amountCents: number; currency: string; method: string | null; paidAt: string }[];
  aiKeyMode: "own" | "operator";
};

/** Lo que el dueño ve en "Mi plan": su propio plan, pagos y topes (solo lectura). */
export async function getOrganizationBillingStatus(
  organizationId: string
): Promise<OrganizationBillingStatus | null> {
  const db = getDb();
  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!org) return null;

  let planName: string | null = null;
  if (org.planCatalogItemId) {
    const [plan] = await db
      .select({ name: schema.billingPlan.name })
      .from(schema.billingPlan)
      .where(eq(schema.billingPlan.id, org.planCatalogItemId))
      .limit(1);
    planName = plan?.name ?? null;
  }
  const [users] = await db
    .select({ total: count() })
    .from(schema.member)
    .where(eq(schema.member.organizationId, organizationId));
  const [locations] = await db
    .select({ total: count() })
    .from(schema.agendaLocation)
    .where(eq(schema.agendaLocation.organizationId, organizationId));
  const [agents] = await db
    .select({ total: count() })
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, organizationId));
  const payments = await db
    .select({
      folio: schema.clientPayment.folio,
      amountCents: schema.clientPayment.amountCents,
      currency: schema.clientPayment.currency,
      method: schema.clientPayment.method,
      paidAt: schema.clientPayment.paidAt,
    })
    .from(schema.clientPayment)
    .where(eq(schema.clientPayment.organizationId, organizationId))
    .orderBy(desc(schema.clientPayment.paidAt))
    .limit(12);

  return {
    organizationName: org.name,
    serviceStatus: org.status,
    planLocked: getPlatform().billing && isPlanLocked(org),
    isTrial: isTrialAccount(org),
    suspendedReason: org.suspendedReason,
    planId: org.planCatalogItemId,
    planName,
    planAmountCents: org.planAmountCents,
    planCurrency: org.planCurrency,
    billingCycle: org.billingCycle,
    nextPaymentDueAt: org.nextPaymentDueAt?.toISOString() ?? null,
    lastPaymentAt: org.lastPaymentAt?.toISOString() ?? null,
    daysLeft: org.nextPaymentDueAt
      ? Math.ceil((org.nextPaymentDueAt.getTime() - Date.now()) / 86_400_000)
      : null,
    users: { current: users?.total ?? 0, max: org.maxUsers },
    locations: { current: locations?.total ?? 0, max: org.maxLocations },
    agents: { current: agents?.total ?? 0, max: org.maxAgents },
    payments: payments.map((p) => ({ ...p, paidAt: p.paidAt.toISOString() })),
    aiKeyMode: await getAiKeyMode(organizationId),
  };
}

/**
 * Organización donde viven los planes del súper-admin (su primera membresía).
 * Sirve igual con sesión que con la llave de servicio, que no trae organización activa.
 */
export async function getAdminOrganizationId(userId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ organizationId: schema.member.organizationId })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    .limit(1);
  return row?.organizationId ?? null;
}

/**
 * Cambia el correo del dueño (owner) de una organización-cliente, para corregir
 * un correo mal capturado al darlo de alta. La contraseña no cambia: la cuenta
 * de credenciales se liga al id del usuario, no al correo.
 */
export async function updateClientOwnerEmail(
  organizationId: string,
  email: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  const [owner] = await db
    .select({ userId: schema.member.userId })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.role, "owner")))
    .limit(1);
  if (!owner) return { ok: false, message: "Este cliente no tiene dueño asignado" };

  const [taken] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, normalized))
    .limit(1);
  if (taken && taken.id !== owner.userId) return { ok: false, message: "Ese correo ya está en uso por otra cuenta" };

  await db.update(schema.user).set({ email: normalized, updatedAt: new Date() }).where(eq(schema.user.id, owner.userId));
  return { ok: true };
}

export type ClientMember = {
  userId: string;
  name: string;
  email: string;
  role: string;
  disabled: boolean;
  lastSeenAt: string | null;
};

/** Todas las cuentas internas de una organización-cliente: el dueño primero, luego el equipo. */
export async function listClientMembers(organizationId: string): Promise<ClientMember[]> {
  const rows = await getDb()
    .select({
      userId: schema.user.id,
      name: schema.user.name,
      email: schema.user.email,
      role: schema.member.role,
      disabledAt: schema.member.disabledAt,
      lastSeenAt: schema.member.lastSeenAt,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(eq(schema.member.organizationId, organizationId))
    .orderBy(asc(schema.member.createdAt));
  const rank = (r: string) => (r === "owner" ? 0 : r === "admin" ? 1 : 2);
  return rows
    .map((r) => ({
      userId: r.userId,
      name: r.name,
      email: r.email,
      role: r.role,
      disabled: !!r.disabledAt,
      lastSeenAt: r.lastSeenAt ? r.lastSeenAt.toISOString() : null,
    }))
    .sort((a, b) => rank(a.role) - rank(b.role));
}

/** Cambia el correo y/o activa o desactiva el acceso de UNA cuenta de la organización. */
export async function updateClientMember(
  organizationId: string,
  userId: string,
  patch: { email?: string; disabled?: boolean }
): Promise<{ ok: true } | { ok: false; message: string }> {
  const db = getDb();
  const [m] = await db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId)))
    .limit(1);
  if (!m) return { ok: false, message: "Esa cuenta no pertenece a este cliente" };

  if (patch.email !== undefined) {
    const email = patch.email.trim().toLowerCase();
    const [taken] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email)).limit(1);
    if (taken && taken.id !== userId) return { ok: false, message: "Ese correo ya está en uso por otra cuenta" };
    await db.update(schema.user).set({ email, updatedAt: new Date() }).where(eq(schema.user.id, userId));
  }
  if (patch.disabled !== undefined) {
    await db.update(schema.member).set({ disabledAt: patch.disabled ? new Date() : null }).where(eq(schema.member.id, m.id));
    // Al desactivar se cierran sus sesiones abiertas.
    if (patch.disabled) await db.delete(schema.session).where(eq(schema.session.userId, userId));
  }
  return { ok: true };
}

/**
 * Alta de una cuenta de equipo en un cliente, hecha por el súper-admin: correo +
 * contraseña inicial, sin invitaciones. Respeta el tope de cuentas del plan
 * (a menos que se pida pasarlo, p. ej. cuentas internas del operador).
 */
export async function createClientMember(
  organizationId: string,
  input: { name: string; email: string; password: string; role: "member" | "admin"; ignoreLimit?: boolean }
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const db = getDb();
  const [org] = await db.select({ id: schema.organization.id }).from(schema.organization).where(eq(schema.organization.id, organizationId)).limit(1);
  if (!org) return { ok: false, status: 404, message: "Cliente no encontrado" };

  if (!input.ignoreLimit) {
    const limit = await canAddOrganizationMember(organizationId);
    if (!limit.allowed) {
      return {
        ok: false,
        status: 403,
        message: `El plan permite hasta ${limit.maxUsers} cuenta(s) y ya tiene ${limit.currentCount}. Amplía el plan o crea la cuenta pasando el límite.`,
      };
    }
  }

  const email = input.email.trim().toLowerCase();
  let newUserId: string;
  try {
    const result = await runInternalSignup(() =>
      getAuth().api.signUpEmail({ body: { name: input.name, email, password: input.password } })
    );
    newUserId = result.user.id;
  } catch (err) {
    const message = err instanceof Error ? err.message : "No se pudo crear la cuenta";
    if (/exist/i.test(message)) return { ok: false, status: 409, message: "Ya existe una cuenta con ese correo" };
    return { ok: false, status: 422, message };
  }

  await db
    .insert(schema.member)
    .values({ id: newId("member"), organizationId, userId: newUserId, role: input.role })
    .onConflictDoNothing();
  await ensureMemberProfiles(organizationId).catch(() => null);
  return { ok: true };
}

export type DeleteClientResult =
  | { ok: true; name: string; usersDeleted: number }
  | { ok: false; code: "not_found" | "not_suspended" | "protected" | "name_mismatch"; message: string };

/**
 * Elimina por completo a un cliente SUSPENDIDO: la organización (todas sus tablas caen por
 * `ON DELETE CASCADE`), las cuentas de equipo que solo pertenecían a ella y sus archivos en disco.
 * No se puede deshacer. Guardias: debe estar suspendida, `confirmName` debe ser su nombre exacto y
 * nunca se borra una organización con un súper-admin dentro (la del operador).
 */
export async function deleteClientOrganization(
  organizationId: string,
  confirmName: string
): Promise<DeleteClientResult> {
  const db = getDb();
  const [org] = await db
    .select({ id: schema.organization.id, name: schema.organization.name, status: schema.organization.status, metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!org) return { ok: false, code: "not_found", message: "El cliente no existe" };
  if (org.status !== "suspended") {
    return { ok: false, code: "not_suspended", message: "Solo se puede eliminar un cliente con el servicio suspendido" };
  }
  // El panel muestra el nombre de marca si lo hay; se acepta ese o el de la cuenta, sin importar mayúsculas.
  const norm = (v: string) => v.trim().toLocaleLowerCase("es");
  const accepted = [org.name, explicitBrandName(org.metadata)].filter((v): v is string => !!v?.trim()).map(norm);
  if (!accepted.includes(norm(confirmName))) {
    return { ok: false, code: "name_mismatch", message: "El nombre escrito no coincide con el del cliente" };
  }

  const members = await db
    .select({ userId: schema.member.userId, isSuperAdmin: schema.user.isSuperAdmin, email: schema.user.email })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(eq(schema.member.organizationId, organizationId));
  if (members.some((m) => m.isSuperAdmin || isSuperAdminEmail(m.email))) {
    return { ok: false, code: "protected", message: "Esta organización tiene un administrador de la instancia y no se puede eliminar" };
  }

  const userIds = members.map((m) => m.userId);
  let usersDeleted = 0;
  await db.transaction(async (tx) => {
    // Cuentas que solo viven en este cliente (las que tengan otra membresía se conservan).
    let orphanIds: string[] = [];
    if (userIds.length > 0) {
      const others = await tx
        .select({ userId: schema.member.userId })
        .from(schema.member)
        .where(and(inArray(schema.member.userId, userIds), sql`${schema.member.organizationId} <> ${organizationId}`));
      const keep = new Set(others.map((o) => o.userId));
      orphanIds = userIds.filter((id) => !keep.has(id));
    }
    await tx.delete(schema.organization).where(eq(schema.organization.id, organizationId));
    if (orphanIds.length > 0) {
      await tx.delete(schema.user).where(and(inArray(schema.user.id, orphanIds), eq(schema.user.isSuperAdmin, false)));
      usersDeleted = orphanIds.length;
    }
  });

  invalidateServiceStatus(organizationId);
  // Archivos del cliente (medios, base de conocimiento). Fuera de la transacción: si falla, solo quedan huérfanos.
  try {
    if (/^[\w.-]+$/.test(organizationId)) await rm(path.join(getEnv().MEDIA_DIR, organizationId), { recursive: true, force: true });
  } catch (err) {
    console.error("[admin] no se pudieron borrar los archivos del cliente eliminado:", organizationId, err);
  }
  console.warn(`[admin] cliente eliminado: ${organizationId} (${org.name}), ${usersDeleted} cuenta(s)`);
  return { ok: true, name: org.name, usersDeleted };
}
