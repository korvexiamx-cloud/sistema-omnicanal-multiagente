import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import {
  deletePaypalCredentials,
  getPaypalCredentialsByOrg,
  paypalWebhookUrl,
  savePaypalCredentials,
  testPaypalConnection,
} from "@/server/payments/paypal";
import { getPreferredProvider, setPreferredProvider } from "@/server/payments/providers";

export const dynamic = "force-dynamic";

/** Conexión de PayPal. El secreto entra y no vuelve a salir (solo los últimos 4). */
export const GET = withPage("settings-payments", async (session) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const creds = await getPaypalCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      status: creds.status,
      clientId: creds.clientId,
      secretLast4: creds.clientSecret.slice(-4),
      mode: creds.mode,
      hasWebhookId: creds.webhookId !== null,
      webhookUrl: paypalWebhookUrl(creds.webhookToken),
    },
  });
});

const putSchema = z
  .object({
    clientId: z.string().trim().min(8).optional(),
    clientSecret: z.string().trim().min(8).optional(),
    mode: z.enum(["sandbox", "live"]).optional(),
    webhookId: z.string().trim().min(4).optional(),
  })
  .refine((b) => (b.clientId && b.clientSecret) || b.webhookId || b.mode, {
    message: "Falta el Client ID y el Secret, el ID del webhook o el modo",
  });

export const PUT = withCapability("payments", async (session, req: Request) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const { clientId, clientSecret, mode, webhookId } = body.data;

  if ((clientId && !clientSecret) || (!clientId && clientSecret)) {
    return apiError(422, "paypal_incomplete", "Pega el Client ID y el Secret juntos");
  }
  const current = await getPaypalCredentialsByOrg(session.organizationId);
  if (clientId && clientSecret) {
    try {
      await testPaypalConnection(mode ?? current?.mode ?? "live", clientId, clientSecret);
    } catch {
      return apiError(422, "paypal_invalid", "Las credenciales de PayPal no son válidas para ese modo (pruebas o real)");
    }
  }
  const saved = await savePaypalCredentials({
    organizationId: session.organizationId,
    clientId,
    clientSecret,
    mode,
    webhookId,
  });
  if (!saved) return apiError(409, "not_connected", "Conecta primero tu Client ID y Secret de PayPal");
  return Response.json({ ok: true, webhookUrl: paypalWebhookUrl(saved.webhookToken) });
});

export const DELETE = withCapability("payments", async (session) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  await deletePaypalCredentials(session.organizationId);
  if ((await getPreferredProvider(session.organizationId)) === "paypal") {
    await setPreferredProvider(session.organizationId, null);
  }
  return Response.json({ ok: true });
});
