import type { Metadata } from "next";
import Link from "next/link";
import { recentStripePayments, stripePaymentsByClient, stripeTotalsByCurrency } from "@/server/admin/ledger";
import { DeletePaymentButton } from "@/components/admin-panel/plan-forms";
import { Card2, Empty, PageBody, Stat, fmtDate, money, tableWrap, td, th } from "@/components/admin-panel/ui";

import { requirePanelPage } from "@/server/admin/guard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contabilidad" };

export default async function AccountingPage() {
  await requirePanelPage(); // el layout no se re-ejecuta al navegar: cada página se protege sola
  const [totals, byClient, payments] = await Promise.all([stripeTotalsByCurrency(), stripePaymentsByClient(), recentStripePayments(200)]);
  const multi = totals.length > 1;
  return (
    <PageBody>
      {totals.length === 0 ? (
        <Card2 title="Aún no hay pagos">
          <Empty>
            Aparecerán aquí en cuanto un cliente pague en línea. Si todavía no cobras así, configúralo en{" "}
            <Link href="/admin/payment-format" className="underline">Formato de pago</Link>.
          </Empty>
        </Card2>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {totals.map((t) => <Stat key={`m-${t.currency}`} label={`Cobrado este mes${multi ? ` (${t.currency})` : ""}`} value={money(t.monthCents, t.currency)} />)}
            {totals.map((t) => <Stat key={`a-${t.currency}`} label={`Cobrado en total${multi ? ` (${t.currency})` : ""}`} value={money(t.allCents, t.currency)} />)}
            <Stat label="Pagos recibidos" value={String(totals.reduce((s, t) => s + t.count, 0))} />
            <Stat label="Clientes que han pagado" value={String(new Set(byClient.map((c) => c.orgId)).size)} />
          </div>
          <Card2 title="Pagos recibidos con Stripe">
            <div className={tableWrap}>
              <table className="w-full min-w-[560px]">
                <thead className="bg-subtle"><tr><th className={th}>Fecha</th><th className={th}>Cliente</th><th className={th}>Plan</th><th className={th}>Monto</th><th className={th}><span className="sr-only">Acciones</span></th></tr></thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.ref} className="border-t">
                      <td className={td}>{fmtDate(p.paidAt)}</td>
                      <td className={td}>{p.orgName}</td>
                      <td className={td}>{p.planName ?? "—"}</td>
                      <td className={td}><strong>{money(p.amountCents, p.currency)}</strong></td>
                      <td className={td}><DeletePaymentButton refId={p.ref} label={`${p.orgName} (${money(p.amountCents, p.currency)})`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {payments.length >= 200 && <p className="text-xs text-text-2">Se muestran los 200 pagos más recientes.</p>}
          </Card2>
          <Card2 title="Cobrado por cliente">
            <div className={tableWrap}>
              <table className="w-full min-w-[480px]">
                <thead className="bg-subtle"><tr><th className={th}>Cliente</th><th className={th}>Pagos</th><th className={th}>Último pago</th><th className={th}>Total pagado</th></tr></thead>
                <tbody>
                  {byClient.map((c) => (
                    <tr key={`${c.orgId}-${c.currency}`} className="border-t">
                      <td className={td}>{c.orgName}</td>
                      <td className={td}>{c.payments}</td>
                      <td className={td}>{fmtDate(c.lastPaidAt)}</td>
                      <td className={td}><strong>{money(c.totalCents, c.currency)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card2>
        </>
      )}
    </PageBody>
  );
}
