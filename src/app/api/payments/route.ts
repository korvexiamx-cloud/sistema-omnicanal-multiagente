import { withPage } from "@/lib/api";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { reconcilePendingLinks } from "@/server/payments/links";
import { listPaymentLinks } from "@/server/payments/queries";
import { listManualPayments } from "@/server/payments/manual";
import { getBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

/** Datos financieros: como Reportes, solo para quien administra. */
export const GET = withPage("payments", async (session) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  await reconcilePendingLinks(session.organizationId);
  const [payments, manualPayments] = await Promise.all([
    listPaymentLinks(session.organizationId),
    listManualPayments(session.organizationId),
  ]);
  const { currency } = await getBranding(session.organizationId);
  return Response.json({ payments, manualPayments, currency });
});
