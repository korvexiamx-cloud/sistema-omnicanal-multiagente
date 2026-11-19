import { after } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isApprovedPaymentFor, isValidMpSignature } from "@/lib/mercadopago";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { markPaymentLinkPaid } from "@/server/payments/links";
import { getMercadoPagoCredentialsByWebhookToken, getMpPayment } from "@/server/payments/mercadopago";

/**
 * Webhook público de Mercado Pago — un segmento secreto por ORGANIZACIÓN (como el de Stripe).
 *
 * Dos capas: el segmento de la URL debe resolver a una conexión (si no, 404) y la firma `x-signature` debe validar
 * contra la clave secreta de ESA organización. La notificación NO trae el estado del pago: se consulta el pago a la
 * API de Mercado Pago con el token del negocio y solo uno `approved`, de este cobro y por el monto, lo marca pagado.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ webhookToken: string }> };

export async function POST(req: Request, { params }: Params) {
  if (!pagosEnabled()) return pagosDisabledResponse();

  const { webhookToken } = await params;
  const creds = await getMercadoPagoCredentialsByWebhookToken(webhookToken);
  if (!creds) return new Response(null, { status: 404 });
  if (!creds.webhookSecret) return new Response(null, { status: 401 });

  const url = new URL(req.url);
  let body: { type?: string; data?: { id?: string | number } } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // Mercado Pago a veces notifica solo por query string.
  }
  const dataId = url.searchParams.get("data.id") ?? (body.data?.id != null ? String(body.data.id) : null);
  const type = url.searchParams.get("type") ?? body.type ?? null;

  const ok = isValidMpSignature({
    signatureHeader: req.headers.get("x-signature"),
    requestId: req.headers.get("x-request-id"),
    dataId,
    secret: creds.webhookSecret,
  });
  if (!ok) return new Response(null, { status: 401 });

  if (type !== "payment" || !dataId) return Response.json({ received: true });

  after(async () => {
    try {
      const payment = await getMpPayment(creds.accessToken, dataId);
      const ref = payment.external_reference;
      if (!ref) return;
      const link = await getDb()
        .select({
          id: schema.paymentLink.id,
          externalId: schema.paymentLink.stripePaymentLinkId,
          amountCents: schema.paymentLink.amountCents,
          currency: schema.paymentLink.currency,
        })
        .from(schema.paymentLink)
        .where(scoped(schema.paymentLink.organizationId, creds.organizationId, eq(schema.paymentLink.id, ref)))
        .limit(1)
        .then((r) => r[0]);
      if (!link || !isApprovedPaymentFor(payment, link)) return;
      await markPaymentLinkPaid(creds.organizationId, link.externalId);
    } catch (err) {
      console.error("[pagos] error procesando la notificación de Mercado Pago:", err);
    }
  });

  return Response.json({ received: true });
}
