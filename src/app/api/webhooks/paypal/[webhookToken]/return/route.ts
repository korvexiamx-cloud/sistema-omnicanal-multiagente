import { isCompletedOrderFor } from "@/lib/paypal";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { markPaymentLinkPaid } from "@/server/payments/links";
import {
  captureOrder,
  getOrder,
  getPaypalCredentialsByWebhookToken,
  loadPaypalLinkByOrder,
} from "@/server/payments/paypal";

/**
 * A donde PayPal regresa al cliente tras aprobar el pago (`?token=<orden>`). Captura la orden en el momento (así el
 * cobro no depende de que el webhook llegue) y le muestra una página de gracias. Es idempotente: recargarla, o que el
 * webhook llegue después, no cobra dos veces. Nunca revela datos del negocio ni del trato.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ webhookToken: string }> };

function page(title: string, text: string, status = 200) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f6f7f9;color:#111}main{max-width:26rem;padding:2rem;text-align:center}h1{font-size:1.25rem}</style></head><body><main><h1>${title}</h1><p>${text}</p></main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export async function GET(req: Request, { params }: Params) {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const { webhookToken } = await params;
  const creds = await getPaypalCredentialsByWebhookToken(webhookToken);
  if (!creds) return new Response(null, { status: 404 });

  const orderId = new URL(req.url).searchParams.get("token");
  const done = page("¡Gracias!", "Recibimos tu pago. Ya puedes cerrar esta ventana y volver a la conversación.");
  if (!orderId) return done;

  try {
    const link = await loadPaypalLinkByOrder(creds.organizationId, orderId);
    if (!link || link.status === "cancelled") {
      return page("Este cobro ya no está disponible", "Escríbenos por la conversación y te mandamos uno nuevo.", 410);
    }
    if (link.status === "paid") return done;

    let order = await getOrder(creds, orderId);
    if (order.status === "APPROVED") order = await captureOrder(creds, orderId);
    if (isCompletedOrderFor(order, link)) {
      await markPaymentLinkPaid(creds.organizationId, link.externalId);
      return done;
    }
    return page("Estamos confirmando tu pago", "En unos momentos te avisamos por la conversación.");
  } catch (err) {
    console.error("[pagos] error al regresar de PayPal:", err);
    return page("Estamos confirmando tu pago", "En unos momentos te avisamos por la conversación.");
  }
}
