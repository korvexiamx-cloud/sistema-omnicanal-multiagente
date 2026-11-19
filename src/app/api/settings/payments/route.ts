import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import {
  getStripeCredentialsByOrg,
  saveStripeCredentials,
  saveStripeWebhookSecret,
  secretKeyLast4,
  setAutoSendStage,
} from "@/server/payments/credentials";
import { testStripeConnection } from "@/server/payments/stripe";

export const dynamic = "force-dynamic";

/** Conexión de Stripe. Los secretos entran y no vuelven a salir. */
export const GET = withPage("settings-payments", async (session) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const creds = await getStripeCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      status: creds.status,
      secretKeyLast4: secretKeyLast4(creds.secretKey),
      hasWebhookSecret: creds.webhookSecret !== null,
      webhookUrl: `${getEnv().APP_BASE_URL}/api/webhooks/stripe/${creds.webhookToken}`,
      autoSendStageId: creds.autoSendStageId,
    },
  });
});

const putSchema = z
  .object({
    // Opcional: con Stripe ya conectado se puede guardar solo el signing secret.
    secretKey: z.string().trim().min(1).optional(),
    webhookSecret: z.string().trim().min(1).optional(),
  })
  .refine((b) => b.secretKey || b.webhookSecret, {
    message: "Falta la secret key o el signing secret",
  });

export const PUT = withCapability("payments", async (session, req: Request) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  const { secretKey, webhookSecret } = body.data;

  // Solo el signing secret: la key ya guardada no se toca ni se vuelve a pedir.
  if (!secretKey) {
    const saved = await saveStripeWebhookSecret(session.organizationId, webhookSecret!);
    if (!saved) {
      return apiError(409, "not_connected", "Conecta primero tu secret key de Stripe");
    }
    return Response.json({ ok: true });
  }

  try {
    await testStripeConnection(secretKey);
  } catch {
    return apiError(422, "stripe_invalid", "La secret key de Stripe no es válida");
  }

  const { webhookToken } = await saveStripeCredentials({
    organizationId: session.organizationId,
    secretKey,
    webhookSecret: webhookSecret ?? null,
  });

  return Response.json({
    connection: {
      status: "connected",
      secretKeyLast4: secretKeyLast4(secretKey),
      hasWebhookSecret: Boolean(webhookSecret),
      webhookUrl: `${getEnv().APP_BASE_URL}/api/webhooks/stripe/${webhookToken}`,
    },
  });
});

const patchSchema = z.object({ autoSendStageId: z.string().trim().nullable() });

/** Solo cambia la etapa que dispara el envío automático — no toca secretos. */
export const PATCH = withCapability("payments", async (session, req: Request) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  await setAutoSendStage(session.organizationId, body.data.autoSendStageId);
  return Response.json({ ok: true });
});
