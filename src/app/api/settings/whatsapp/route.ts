import { isWhatsappEnabled } from "@/server/org-features";
import { z } from "zod";
import { isCurrentUserSuperAdmin } from "@/lib/auth/session";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import {
  getCredentialsByOrg,
  saveCredentials,
  tokenLast4,
} from "@/server/whatsapp/credentials";
import {
  getBusinessVerificationStatus,
  subscribeAppToWaba,
  testConnection,
} from "@/server/whatsapp/connect";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

export const GET = withPage("settings-channels", async (session) => {
  if (!(await isWhatsappEnabled(session.organizationId))) return new Response(null, { status: 404 });
  const creds = await getCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  const businessVerificationStatus =
    creds.status === "connected"
      ? await getBusinessVerificationStatus(creds.wabaId, creds.token)
      : "unknown";
  return Response.json({
    connection: {
      wabaId: creds.wabaId,
      phoneNumberId: creds.phoneNumberId,
      displayPhoneNumber: creds.displayPhoneNumber,
      verifiedName: creds.verifiedName,
      status: creds.status,
      tokenLast4: tokenLast4(creds.token),
      businessVerificationStatus,
    },
  });
});

const putSchema = z.object({
  wabaId: z.string().trim().min(1),
  phoneNumberId: z.string().trim().min(1),
  token: z.string().trim().min(1),
});

/** Guarda la conexión: re-valida contra Meta, cifra y suscribe (FR-040). */
export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await isWhatsappEnabled(session.organizationId))) return new Response(null, { status: 404 });
  if (!(await isCurrentUserSuperAdmin())) {
    return apiError(
      403,
      "forbidden",
      "Conecta tu WhatsApp con Meta desde esta pantalla; pegar credenciales a mano es solo para el equipo técnico"
    );
  }
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  const check = await testConnection(body.data.phoneNumberId, body.data.token);
  if (!check.ok) {
    const status = check.code === "meta_unavailable" ? 503 : 422;
    return apiError(status, check.code, check.message);
  }

  await saveCredentials({
    organizationId: session.organizationId,
    wabaId: body.data.wabaId,
    phoneNumberId: body.data.phoneNumberId,
    token: body.data.token,
    displayPhoneNumber: check.displayPhoneNumber,
    verifiedName: check.verifiedName,
  });

  // Best-effort: necesaria en modo directo; el modo agencia usa su override.
  await subscribeAppToWaba(body.data.wabaId, body.data.token);

  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "whatsapp.credentials_saved",
    entityType: "meta_credentials",
    metadata: {
      wabaId: body.data.wabaId,
      phoneNumberId: body.data.phoneNumberId,
      // Nunca el token: solo lo que ayuda a identificar el cambio sin exponer el secreto.
      tokenLast4: body.data.token.slice(-4),
    },
  });

  return Response.json({
    ok: true,
    displayPhoneNumber: check.displayPhoneNumber,
  });
});
