import type { Metadata } from "next";
import Link from "next/link";
import { aiBilled, billed, lastMonths, owes, profit, realCost, voiceBilled } from "@/lib/ai-billing";
import { listClientOrganizations } from "@/server/admin/clients";
import { listAiPaid } from "@/server/admin/ledger";
import { getUsageHistory } from "@/server/admin/usage-report";
import { toggleAiPaidAction } from "@/app/(app)/admin/actions";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card2, Empty, PageBody, Stat, tableWrap, td, th, usd } from "@/components/admin-panel/ui";

import { requirePanelPage } from "@/server/admin/guard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "API de IA" };

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthLabel = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const mxn = (n: number, r: number) => (n * r).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

export default async function AiUsagePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePanelPage(); // el layout no se re-ejecuta al navegar: cada página se protege sola
  const sp = await searchParams;
  const months = lastMonths(12);
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : months[0]!;
  const [clients, hist, paid] = await Promise.all([listClientOrganizations(), getUsageHistory(12), listAiPaid()]);
  const usageOf = (id: string, m: string) => hist.rows.find((r) => r.organizationId === id && r.month === m);
  const rate = hist.usdMxnRate;

  const rows = clients.map((c) => {
    const u = usageOf(c.id, month);
    return { c, u, billedUsd: billed(c, u), voiceUsd: voiceBilled(c, u), costUsd: (u?.costUsd ?? 0) + (u?.voiceCostUsd ?? 0), profitUsd: profit(c, u), isPaid: paid.has(`${c.id}|${month}`) };
  });
  const owing = rows.filter((r) => owes(r.c));
  const totalBilled = owing.reduce((a, r) => a + r.billedUsd, 0);
  const totalPaid = owing.filter((r) => r.isPaid).reduce((a, r) => a + r.billedUsd, 0);
  const totalDebt = totalBilled - totalPaid;
  const totalCost = owing.reduce((a, r) => a + realCost(r.c, r.u), 0);
  const totalProfit = owing.reduce((a, r) => a + r.profitUsd, 0);

  return (
    <PageBody>
      <nav aria-label="Mes" className="flex flex-wrap gap-2 text-sm">
        {months.map((m) => (
          <Link key={m} href={`/admin/ai-usage?month=${m}`} aria-current={m === month ? "true" : undefined} className={`rounded-full border px-3 py-0.5 ${m === month ? "border-brand bg-brand-soft text-brand-text" : "text-text-2 hover:text-foreground"}`}>
            {monthLabel(m)}
          </Link>
        ))}
      </nav>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={`Te deben (${monthLabel(month)})`} value={usd(totalDebt)} sub={`≈ ${mxn(totalDebt, rate)} MXN · cobrado ${usd(totalPaid)} de ${usd(totalBilled)}`} tone={totalDebt > 0 ? "warn" : undefined} />
        <Stat label="Costo real" value={usd(totalCost)} sub={`≈ ${mxn(totalCost, rate)} MXN`} />
        <Stat label="Tu ganancia" value={usd(totalProfit)} sub={`≈ ${mxn(totalProfit, rate)} MXN`} />
      </div>

      <Card2 title={`Deudas por cliente · ${monthLabel(month)}`}>
        <div className={tableWrap}>
          <table className="w-full min-w-[760px]">
            <thead className="bg-subtle"><tr><th className={th}>Cliente</th><th className={th}>API</th><th className={th}>Llamadas</th><th className={th}>Voz</th><th className={th}>Costo real</th><th className={th}>Te debe</th><th className={th}>Ganancia</th><th className={th}>¿Pagó?</th></tr></thead>
            <tbody>
              {rows.map(({ c, u, billedUsd, voiceUsd, costUsd, profitUsd, isPaid }) => (
                <tr key={c.id} className="border-t">
                  <td className={td}>
                    <Link href={`/admin/clients/${c.id}`} className="flex items-center gap-2">
                      <ContactAvatar name={c.brandName?.trim() || c.name} seed={c.id} size="sm" /><span>{c.brandName?.trim() || c.name}</span>
                    </Link>
                  </td>
                  <td className={td}><Badge variant={c.aiKeyMode === "operator" ? "default" : "secondary"}>{c.aiKeyMode === "operator" ? "Del operador" : "Propia"}</Badge></td>
                  <td className={td}>{u?.calls ?? 0}</td>
                  <td className={td}>{c.fishKeyConfigured ? <>{u?.voiceCalls ?? 0}{voiceUsd > 0 && <span className="text-text-2"> · {usd(voiceUsd)}</span>}</> : "—"}</td>
                  <td className={td}>{usd(costUsd)}</td>
                  <td className={td}>{owes(c) ? <strong>{usd(billedUsd)}</strong> : "—"}{c.aiKeyMode === "operator" && c.aiCostMultiplier > 1 && <span className="text-text-2"> x{c.aiCostMultiplier}</span>}</td>
                  <td className={td}>{owes(c) ? usd(profitUsd) : "—"}</td>
                  <td className={td}>
                    {owes(c) ? (
                      <form action={toggleAiPaidAction}>
                        <input type="hidden" name="org" value={c.id} />
                        <input type="hidden" name="month" value={month} />
                        <input type="hidden" name="paid" value={isPaid ? "1" : "0"} />
                        <Button type="submit" size="sm" variant={isPaid ? "secondary" : "outline"} title={isPaid ? "Quitar la marca de pagado" : "Marcar este mes como pagado"}>{isPaid ? "Pagó" : "Marcar pagado"}</Button>
                      </form>
                    ) : "—"}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8}><Empty>Sin clientes.</Empty></td></tr>}
            </tbody>
          </table>
        </div>
      </Card2>

      <Card2 title="Historial mes con mes">
        <div className={tableWrap}>
          <table className="w-full min-w-[900px]">
            <thead className="bg-subtle"><tr><th className={th}>Cliente</th>{months.map((m) => <th key={m} className={th}>{monthLabel(m).slice(0, 3)} {m.slice(2, 4)}</th>)}</tr></thead>
            <tbody>
              {clients.filter(owes).map((c) => (
                <tr key={c.id} className="border-t">
                  <td className={td}><Link href={`/admin/clients/${c.id}`} className="underline">{c.brandName?.trim() || c.name}</Link></td>
                  {months.map((m) => {
                    const b = aiBilled(c, usageOf(c.id, m)) + voiceBilled(c, usageOf(c.id, m));
                    const isPaid = paid.has(`${c.id}|${m}`);
                    return (
                      <td key={m} className={`${td} ${b > 0 ? (isPaid ? "text-success-text" : "text-warning-text") : "text-text-3"}`}>
                        {b > 0 ? b.toFixed(2) : "—"}
                        {b > 0 && <span className="sr-only">{isPaid ? " (pagado)" : " (pendiente)"}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card2>
    </PageBody>
  );
}
