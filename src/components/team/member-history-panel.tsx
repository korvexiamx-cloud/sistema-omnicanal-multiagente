"use client";

import { useEffect, useState } from "react";
import { INVOICE_DOC_LABEL, INVOICE_STATUS_LABEL } from "@/lib/invoice";
import { formatMoneyCents } from "@/lib/money";
import type { CurrencyTotal, MemberHistory } from "@/lib/member-history";
import { cn } from "@/lib/utils";
import { CollapsibleSection } from "@/components/ui/collapsible-section";

const RANGES = [
  { days: 30, label: "30 días" },
  { days: 90, label: "90 días" },
  { days: 365, label: "1 año" },
] as const;

function Totals({ title, rows, empty }: { title: string; rows: CurrencyTotal[]; empty: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs font-medium text-text-3">{title}</p>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-text-3">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {rows.map((r) => (
            <li key={r.currency} className="text-sm">
              <span className="font-semibold tabular-nums">{formatMoneyCents(r.totalCents, r.currency)}</span>{" "}
              <span className="text-xs text-text-3">
                · {r.count} {r.count === 1 ? "documento" : "documentos"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Historial de un miembro del equipo: cotizaciones que emitió (vigentes y cerradas), ventas pagadas a su nombre,
 * pagos manuales que registró y servicios que realizó. Cada quien ve el suyo; quien administra, el de cualquiera.
 */
export function MemberHistoryPanel({ userId }: { userId: string }) {
  const [days, setDays] = useState<number>(90);
  const [h, setH] = useState<MemberHistory | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    let alive = true;
    setState("loading");
    void fetch(`/api/team/members/${userId}/history?days=${days}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ history: MemberHistory }>) : Promise.reject()))
      .then((d) => {
        if (!alive) return;
        setH(d.history);
        setState("ok");
      })
      .catch(() => alive && setState("error"));
    return () => {
      alive = false;
    };
  }, [userId, days]);

  return (
    <section className="space-y-4" aria-label="Historial de cotizaciones y ventas">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="inline-flex rounded-md border p-0.5" role="tablist" aria-label="Periodo">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              role="tab"
              aria-selected={days === r.days}
              onClick={() => setDays(r.days)}
              className={cn(
                "rounded px-3 py-1 text-xs font-semibold",
                days === r.days ? "bg-brand text-brand-fg" : "text-text-3 hover:text-foreground"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {state === "error" && <p className="text-sm text-destructive">No se pudo cargar el historial.</p>}
      {state === "loading" && !h && <p className="text-sm text-text-3">Cargando…</p>}

      {h && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Totals title="Cotizaciones emitidas" rows={h.quotes} empty="Ninguna en este periodo" />
            <Totals title="Ventas pagadas" rows={h.sales} empty="Ninguna en este periodo" />
            <Totals title="Pagos manuales registrados" rows={h.manualPayments} empty="Ninguno en este periodo" />
            <div className="rounded-lg border p-3">
              <p className="text-xs font-medium text-text-3">Cotizaciones</p>
              <p className="mt-1 text-sm">
                <span className="font-semibold tabular-nums">{h.quotesOpen}</span> vigentes ·{" "}
                <span className="font-semibold tabular-nums">{h.quotesClosed}</span> cerradas
              </p>
            </div>
          </div>

          <CollapsibleSection title="Servicios realizados" summary={String(h.services.length)}>
            {h.services.length === 0 ? (
              <p className="text-sm text-text-3">Ninguna cita atendida en este periodo.</p>
            ) : (
              <ul className="divide-y">
                {h.services.map((s) => (
                  <li key={s.name} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span>{s.name}</span>
                    <span className="tabular-nums text-text-2">{s.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </CollapsibleSection>

          <CollapsibleSection title="Documentos recientes" summary={String(h.documents.length)}>
            {h.documents.length === 0 ? (
              <p className="text-sm text-text-3">Sin documentos a su nombre en este periodo.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-text-3">
                    <tr>
                      <th className="px-3 py-2 font-medium">Folio</th>
                      <th className="px-3 py-2 font-medium">Tipo</th>
                      <th className="px-3 py-2 font-medium">Cliente</th>
                      <th className="px-3 py-2 font-medium">Estado</th>
                      <th className="px-3 py-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {h.documents.map((d) => (
                      <tr key={d.id}>
                        <td className="px-3 py-2 tabular-nums">{d.number}</td>
                        <td className="px-3 py-2">{INVOICE_DOC_LABEL[d.docType]}</td>
                        <td className="px-3 py-2">{d.clientName}</td>
                        <td className="px-3 py-2">{INVOICE_STATUS_LABEL[d.status]}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMoneyCents(d.totalCents, d.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleSection>
        </>
      )}
    </section>
  );
}
