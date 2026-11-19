/**
 * Resumen de lo que hizo un miembro del equipo (cotizaciones, ventas, servicios). La agregación es pura para
 * probarla sola: la consulta (`server/team/member-history.ts`) solo trae las filas.
 */
export type MemberDoc = {
  id: string;
  number: string;
  docType: "recibo" | "factura" | "cotizacion";
  status: "pendiente" | "pagada" | "cancelada";
  clientName: string;
  currency: string;
  totalCents: number;
  issuedAt: string;
};

export type CurrencyTotal = { currency: string; count: number; totalCents: number };

export type MemberHistory = {
  from: string;
  to: string;
  /** Cotizaciones emitidas, por moneda. */
  quotes: CurrencyTotal[];
  /** Cotizaciones que siguen vigentes (pendientes) y las que ya no. */
  quotesOpen: number;
  quotesClosed: number;
  /** Ventas: recibos y facturas PAGADOS, por moneda. */
  sales: CurrencyTotal[];
  /** Pagos manuales que registró (efectivo, transferencia…), por moneda. */
  manualPayments: CurrencyTotal[];
  /** Servicios realizados (citas atendidas), por nombre. */
  services: { name: string; count: number }[];
  /** Los documentos más recientes, para la lista. */
  documents: MemberDoc[];
};

function addTo(map: Map<string, CurrencyTotal>, currency: string, cents: number) {
  const cur = map.get(currency) ?? { currency, count: 0, totalCents: 0 };
  cur.count += 1;
  cur.totalCents += cents;
  map.set(currency, cur);
}

const byCurrency = (m: Map<string, CurrencyTotal>) => [...m.values()].sort((a, b) => a.currency.localeCompare(b.currency));

/** Cotizaciones y ventas a partir de los documentos del rango. Una cotización cancelada no cuenta como emitida vigente. */
export function summarizeMemberDocs(
  docs: MemberDoc[]
): Pick<MemberHistory, "quotes" | "quotesOpen" | "quotesClosed" | "sales" | "documents"> {
  const quotes = new Map<string, CurrencyTotal>();
  const sales = new Map<string, CurrencyTotal>();
  let open = 0;
  let closed = 0;
  for (const d of docs) {
    if (d.docType === "cotizacion") {
      addTo(quotes, d.currency, d.totalCents);
      if (d.status === "pendiente") open += 1;
      else closed += 1;
    } else if (d.status === "pagada") {
      addTo(sales, d.currency, d.totalCents);
    }
  }
  return {
    quotes: byCurrency(quotes),
    quotesOpen: open,
    quotesClosed: closed,
    sales: byCurrency(sales),
    documents: docs.slice(0, 50),
  };
}
