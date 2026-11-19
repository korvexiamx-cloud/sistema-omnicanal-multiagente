import { getPlatform, platformOff404 } from "@/lib/platform-mode";
import { handleStripeEvent, verifyWebhook } from "@/server/admin/stripe";

export const dynamic = "force-dynamic";

/**
 * Webhook de Stripe del OPERADOR: al confirmarse un pago actualiza el plan del cliente. Sin sesión (lo llama Stripe):
 * la firma `Stripe-Signature` con el secreto guardado en Administración → Formato de pago es lo único que lo protege.
 * Es distinto de `/api/webhooks/stripe/[token]`, que atiende los links de cobro de cada negocio a SUS clientes.
 */
export async function POST(req: Request) {
  if (!getPlatform().adminApi) return platformOff404();
  const raw = await req.text();
  if (!(await verifyWebhook(raw, req.headers.get("stripe-signature")))) {
    return Response.json({ error: "Firma inválida" }, { status: 400 });
  }
  let event: Parameters<typeof handleStripeEvent>[0];
  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
  }
  try {
    await handleStripeEvent(event);
  } catch (e) {
    console.error("[stripe-webhook]", e instanceof Error ? e.message : e);
    return Response.json({ error: "No se pudo procesar" }, { status: 500 });
  }
  return Response.json({ received: true });
}
