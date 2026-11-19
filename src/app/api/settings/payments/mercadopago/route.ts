import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { isMpSandboxToken } from "@/lib/mercadopago";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import {
  deleteMercadoPagoCredentials,
  getMercadoPagoCredentialsByOrg,
  mercadoPagoWebhookUrl,
  saveMercadoPagoCredentials,
  testMercadoPagoConnection,
} from "@/server/payments/mercadopago";
import { getPreferredProvider, setPreferredProvider } from "@/server/payments/providers";

export const dynamic = "force-dynamic";

/** Conexión de Mercado Pago. Los secretos entran y no vuelven a salir (solo los últimos 4). */
export const GET = withPage("settings-payments", async (session) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const creds = await getMercadoPagoCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      status: creds.status,
      accessTokenLast4: creds.accessToken.slice(-4),
      sandbox: isMpSandboxToken(creds.accessToken),
      hasWebhookSecret: creds.webhookSecret !== null,
      webhookUrl: mercadoPagoWebhookUrl(creds.webhookToken),
    },
  });
});

const putSchema = z
  .object({
    accessToken: z.string().trim().min(10).optional(),
    webhookSecret: z.string().trim().min(8).optional(),
  })
  .refine((b) => b.accessToken || b.webhookSecret, { message: "Falta el access token o la clave secreta" });

export const PUT = withCapability("payments", async (session, req: Request) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const { accessToken, webhookSecret } = body.data;

  if (accessToken) {
    try {
      await testMercadoPagoConnection(accessToken);
    } catch {
      return apiError(422, "mercadopago_invalid", "El access token de Mercado Pago no es válido");
    }
  }
  const saved = await saveMercadoPagoCredentials({
    organizationId: session.organizationId,
    accessToken,
    webhookSecret,
  });
  if (!saved) return apiError(409, "not_connected", "Conecta primero tu access token de Mercado Pago");
  return Response.json({ ok: true, webhookUrl: mercadoPagoWebhookUrl(saved.webhookToken) });
});

export const DELETE = withCapability("payments", async (session) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  await deleteMercadoPagoCredentials(session.organizationId);
  // Si era el predeterminado, vuelve a «el primero conectado».
  if ((await getPreferredProvider(session.organizationId)) === "mercadopago") {
    await setPreferredProvider(session.organizationId, null);
  }
  return Response.json({ ok: true });
});
