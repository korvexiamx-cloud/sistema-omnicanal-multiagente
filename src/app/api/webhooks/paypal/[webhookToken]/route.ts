import { after } from "next/server";
import { isCompletedOrderFor, readEvent, type PpEvent } from "@/lib/paypal";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { markPaymentLinkPaid } from "@/server/payments/links";
import {
  captureOrder,
  getOrder,
  getPaypalCredentialsByWebhookToken,
  loadPaypalLinkByOrder,
  verifyWebhook,
} from "@/server/payments/paypal";

/**
 * Webhook público de PayPal — un segmento secreto por ORGANIZACIÓN. La firma se verifica con la API de PayPal
 * (`verify-webhook-signature`) usando el ID del webhook que el negocio registró; sin ese ID se rechaza todo.
 *
 * Eventos: `CHECKOUT.ORDER.APPROVED` (el cliente aprobó: se CAPTURA la orden, que es lo que cobra) y
 * `PAYMENT.CAPTURE.COMPLETED` (cobro completado). En ambos se vuelve a leer la orden a PayPal: solo una
 * completada, de este cobro y por el monto lo marca pagado. Un cobro cancelado en el CRM nunca se captura.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ webhookToken: string }> };

export async function POST(req: Request, { params }: Params) {
  if (!pagosEnabled()) return pagosDisabledResponse();

  const { webhookToken } = await params;
  const creds = await getPaypalCredentialsByWebhookToken(webhookToken);
  if (!creds) return new Response(null, { status: 404 });
  if (!creds.webhookId) return new Response(null, { status: 401 });

  let event: PpEvent;
  try {
    event = (await req.json()) as PpEvent;
  } catch {
    return Response.json({ received: true });
  }
  if (!(await verifyWebhook(creds, req.headers, event))) return new Response(null, { status: 401 });

  const parsed = readEvent(event);
  if (!parsed) return Response.json({ received: true });

  after(async () => {
    try {
      const orderId = parsed.orderId;
      if (!orderId) return;
      const link = await loadPaypalLinkByOrder(creds.organizationId, orderId);
      if (!link || link.status !== "created") return; // desconocido, ya pagado o cancelado en el CRM

      let order = await getOrder(creds, orderId);
      if (parsed.kind === "order_approved" && order.status === "APPROVED") {
        order = await captureOrder(creds, orderId);
      }
      if (isCompletedOrderFor(order, link)) await markPaymentLinkPaid(creds.organizationId, link.externalId);
    } catch (err) {
      console.error("[pagos] error procesando el evento de PayPal:", err);
    }
  });

  return Response.json({ received: true });
}
