import { sumable } from "@/lib/money";

/**
 * Totales por etapa del pipeline. El servidor los calcula con una consulta
 * agregada (`server/leads/totals.ts`); aquí vive lo que comparten servidor y
 * cliente: el tipo, cuánto aporta un trato y el ajuste instantáneo al mover o
 * editar una tarjeta (el siguiente refetch lo reconcilia con el servidor).
 * Todo en CENTAVOS enteros.
 */
export type StageTotals = {
  stageId: string;
  kind: "open" | "won" | "lost";
  /** Etapa STAFF (equipo): no es prospecto, no entra en «Pipeline abierto». */
  isStaff?: boolean;
  count: number;
  /** Suma de lo que está en la moneda del negocio. */
  totalCents: number;
  withoutAmount: number;
  otherCurrency: number;
};

type Amount = { amountCents: number | null; currency: string | null };

/** Qué aporta un trato a los totales de su etapa. */
function contribution(a: Amount, businessCurrency: string) {
  if (a.amountCents === null) return { cents: 0, withoutAmount: 1, otherCurrency: 0 };
  if (!sumable(a, businessCurrency)) return { cents: 0, withoutAmount: 0, otherCurrency: 1 };
  return { cents: a.amountCents, withoutAmount: 0, otherCurrency: 0 };
}

/** Quita `before` de su etapa y suma `after` a la suya (mover y/o cambiar monto). */
export function adjustTotals(
  totals: StageTotals[],
  change: {
    fromStageId: string;
    toStageId: string;
    before: Amount;
    after: Amount;
  },
  businessCurrency: string
): StageTotals[] {
  const out = contribution(change.before, businessCurrency);
  const inn = contribution(change.after, businessCurrency);
  return totals.map((t) => {
    let next = t;
    if (t.stageId === change.fromStageId) {
      next = {
        ...next,
        count: next.count - 1,
        totalCents: next.totalCents - out.cents,
        withoutAmount: next.withoutAmount - out.withoutAmount,
        otherCurrency: next.otherCurrency - out.otherCurrency,
      };
    }
    if (t.stageId === change.toStageId) {
      next = {
        ...next,
        count: next.count + 1,
        totalCents: next.totalCents + inn.cents,
        withoutAmount: next.withoutAmount + inn.withoutAmount,
        otherCurrency: next.otherCurrency + inn.otherCurrency,
      };
    }
    return next;
  });
}

/** Pipeline abierto: las etapas `open` (excluye Cliente=won, Perdido=lost y STAFF). */
export function summarizeOpen(totals: StageTotals[]): { cents: number; deals: number } {
  let cents = 0;
  let deals = 0;
  for (const t of totals) {
    if (t.kind !== "open" || t.isStaff) continue;
    cents += t.totalCents;
    deals += t.count;
  }
  return { cents, deals };
}
