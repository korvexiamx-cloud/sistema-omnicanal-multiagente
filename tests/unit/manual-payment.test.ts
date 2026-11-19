import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Pago manual: lo que valida `createManualPayment` antes de escribir (fecha, contacto, servicio ajeno) y lo que guarda.
 * La base va simulada con una cola de resultados por consulta, en el orden en que el código las hace.
 */

const selectRows: unknown[][] = [];
const inserted: Record<string, unknown>[] = [];

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => {
      const c: Record<string, unknown> = {};
      for (const m of ["from", "where", "innerJoin", "leftJoin", "orderBy"]) c[m] = () => c;
      c.limit = () => Promise.resolve(selectRows.shift() ?? []);
      return c;
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        inserted.push(v);
        return Promise.resolve();
      },
    }),
  }),
  schema: {
    contact: { organizationId: "organizationId", id: "id" },
    leadItem: { organizationId: "organizationId", id: "id", contactId: "contactId" },
    manualPayment: {},
  },
}));
vi.mock("@/server/branding", () => ({ getBranding: async () => ({ currency: "MXN" }) }));
const issueReceipt = vi.fn(async (..._a: unknown[]) => null);
vi.mock("@/server/invoices/receipt", () => ({ issueManualPaymentReceipt: (...a: unknown[]) => issueReceipt(...a) }));

const NOW = new Date("2026-10-08T18:00:00.000Z");
const base = { organizationId: "org_1", userId: "u_1", contactId: "ct_1", amountCents: 65000, method: "efectivo" as const, now: NOW };

describe("registrar un pago manual", () => {
  beforeEach(() => {
    selectRows.length = 0;
    inserted.length = 0;
  });

  it("guarda el pago con la moneda del negocio, el método, la nota recortada y quién lo capturó", async () => {
    selectRows.push([{ id: "ct_1" }]);
    const { createManualPayment } = await import("@/server/payments/manual");
    const res = await createManualPayment({ ...base, note: "  anticipo  " });
    expect(res.ok).toBe(true);
    expect(inserted[0]).toMatchObject({
      organizationId: "org_1",
      contactId: "ct_1",
      amountCents: 65000,
      currency: "MXN",
      method: "efectivo",
      note: "anticipo",
      createdByUserId: "u_1",
      leadItemId: null,
    });
    // Sin fecha, es «ahora».
    expect((inserted[0]!.paidAt as Date).toISOString()).toBe(NOW.toISOString());
  });

  it("acepta un pago de días atrás (se cobró antes de registrarlo)", async () => {
    selectRows.push([{ id: "ct_1" }]);
    const { createManualPayment } = await import("@/server/payments/manual");
    const antes = new Date("2026-10-05T12:00:00.000Z");
    const res = await createManualPayment({ ...base, paidAt: antes });
    expect(res.ok).toBe(true);
    expect((inserted[0]!.paidAt as Date).toISOString()).toBe(antes.toISOString());
  });

  it("rechaza una fecha futura (más de un día adelante) sin escribir nada", async () => {
    const { createManualPayment } = await import("@/server/payments/manual");
    const res = await createManualPayment({ ...base, paidAt: new Date("2026-10-12T12:00:00.000Z") });
    expect(res).toEqual({ ok: false, error: "future_date" });
    expect(inserted).toHaveLength(0);
  });

  it("rechaza un contacto que no es de la organización", async () => {
    selectRows.push([]);
    const { createManualPayment } = await import("@/server/payments/manual");
    expect(await createManualPayment(base)).toEqual({ ok: false, error: "contact_not_found" });
    expect(inserted).toHaveLength(0);
  });

  it("no deja ligar el pago al servicio de OTRO contacto", async () => {
    selectRows.push([{ id: "ct_1" }]);
    selectRows.push([{ contactId: "ct_otro" }]);
    const { createManualPayment } = await import("@/server/payments/manual");
    expect(await createManualPayment({ ...base, leadItemId: "li_9" })).toEqual({ ok: false, error: "item_not_found" });
    expect(inserted).toHaveLength(0);
  });

  it("liga el pago a un servicio del mismo contacto", async () => {
    selectRows.push([{ id: "ct_1" }]);
    selectRows.push([{ contactId: "ct_1" }]);
    const { createManualPayment } = await import("@/server/payments/manual");
    const res = await createManualPayment({ ...base, leadItemId: "li_1" });
    expect(res.ok).toBe(true);
    expect(inserted[0]).toMatchObject({ leadItemId: "li_1" });
  });
});
