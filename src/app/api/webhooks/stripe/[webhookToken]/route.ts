import { after } from "next/server";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { getStripeCredentialsByWebhookToken } from "@/server/payments/credentials";
import { isValidStripeSignature, type StripeCheckoutSessionCompleted } from "@/server/payments/stripe";
import { markPaymentLinkPaid } from "@/server/payments/links";

/**
 * Webhook público de Stripe — un segmento secreto por ORGANIZACIÓN (a
 * diferencia de WhatsApp/Instagram, que comparten uno de instancia: aquí
 * cada negocio tiene su propia cuenta de Stripe y registra su propia URL).
 *
 * Dos capas: el segmento de la URL debe resolver a una conexión (si no,
 * 404 — nunca se revela si el token existe), y la firma `Stripe-Signature`
 * debe validar contra el secreto del webhook de ESA organización. Sin
 * webhook secret configurado, se rechaza: a diferencia de otros webhooks del
 * CRM, este confirma pagos — no hay versión "sin firma" aceptable.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ webhookToken: string }> };

export async function POST(req: Request, { params }: Params) {
  if (!pagosEnabled()) return pagosDisabledResponse();

  const { webhookToken } = await params;
  const creds = await getStripeCredentialsByWebhookToken(webhookToken);
  if (!creds) return new Response(null, { status: 404 });
  if (!creds.webhookSecret) return new Response(null, { status: 401 });

  const rawBody = await req.text();
  const signature = req.headers.get("stripe-signature");
  if (!isValidStripeSignature(rawBody, signature, creds.webhookSecret)) {
    return new Response(null, { status: 401 });
  }

  let event: { type?: string; data?: { object?: unknown } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return Response.json({ received: true });
  }

  after(async () => {
    // `async_payment_succeeded`: métodos de pago diferido (OXXO, transferencia)
    // completan la sesión sin pagar y el dinero llega después.
    if (
      event.type !== "checkout.session.completed" &&
      event.type !== "checkout.session.async_payment_succeeded"
    ) {
      return;
    }
    const session = event.data?.object as StripeCheckoutSessionCompleted | undefined;
    if (!session?.payment_link || session.payment_status !== "paid") return;
    try {
      await markPaymentLinkPaid(creds.organizationId, session.payment_link);
    } catch (err) {
      console.error("[pagos] error procesando checkout.session.completed:", err);
    }
  });

  return Response.json({ received: true });
}
