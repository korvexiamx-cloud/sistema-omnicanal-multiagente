import { describe, expect, it } from "vitest";
import { summarizeMemberDocs, type MemberDoc } from "@/lib/member-history";

const doc = (patch: Partial<MemberDoc>): MemberDoc => ({
  id: Math.random().toString(36).slice(2),
  number: "0001",
  docType: "cotizacion",
  status: "pendiente",
  clientName: "Ana",
  currency: "MXN",
  totalCents: 100_00,
  issuedAt: "2026-10-01T12:00:00.000Z",
  ...patch,
});

describe("resumen del historial de un miembro", () => {
  it("separa cotizaciones (vigentes y cerradas) de ventas pagadas", () => {
    const s = summarizeMemberDocs([
      doc({ totalCents: 1000_00 }),
      doc({ totalCents: 500_00, status: "cancelada" }),
      doc({ docType: "recibo", status: "pagada", totalCents: 300_00 }),
      doc({ docType: "factura", status: "pagada", totalCents: 700_00 }),
      doc({ docType: "recibo", status: "pendiente", totalCents: 999_00 }),
    ]);
    expect(s.quotes).toEqual([{ currency: "MXN", count: 2, totalCents: 1500_00 }]);
    expect(s.quotesOpen).toBe(1);
    expect(s.quotesClosed).toBe(1);
    // una venta pendiente todavía no es venta
    expect(s.sales).toEqual([{ currency: "MXN", count: 2, totalCents: 1000_00 }]);
  });

  it("no mezcla monedas", () => {
    const s = summarizeMemberDocs([
      doc({ docType: "recibo", status: "pagada", currency: "USD", totalCents: 50_00 }),
      doc({ docType: "recibo", status: "pagada", currency: "MXN", totalCents: 100_00 }),
    ]);
    expect(s.sales.map((x) => x.currency)).toEqual(["MXN", "USD"]);
  });

  it("sin documentos todo queda en cero y la lista se topa a 50", () => {
    const empty = summarizeMemberDocs([]);
    expect(empty).toMatchObject({ quotes: [], sales: [], quotesOpen: 0, quotesClosed: 0, documents: [] });
    const many = summarizeMemberDocs(Array.from({ length: 80 }, () => doc({})));
    expect(many.documents).toHaveLength(50);
  });
});
