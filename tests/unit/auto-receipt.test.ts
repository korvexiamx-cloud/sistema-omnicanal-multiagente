import { beforeEach, describe, expect, it, vi } from "vitest";

/** Recibo automático de un pago manual: solo si el negocio lo encendió (apagado por defecto), pagado y ligado al contacto. */

let autoReceipt = false;
let contactRows: unknown[] = [{ name: "Lety", phone: "526641112233" }];
const createInvoice = vi.fn(async (..._a: unknown[]) => ({ number: "R-0007" }));

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => {
      const c: Record<string, unknown> = {};
      for (const m of ["from", "where", "innerJoin"]) c[m] = () => c;
      (c as { then: unknown }).then = (res: (v: unknown) => void) => res(contactRows);
      return c;
    },
  }),
  schema: { contact: { organizationId: "o", id: "i", name: "n", phone: "p" }, lead: {} },
}));
vi.mock("@/lib/db/tenant", () => ({ scoped: () => undefined }));
vi.mock("@/server/invoices/service", () => ({
  getProfile: async () => ({ autoReceiptOnPayment: autoReceipt, businessName: "el operador" }),
  createInvoice: (...a: unknown[]) => createInvoice(...a),
}));

import { issueManualPaymentReceipt } from "@/server/invoices/receipt";

const input = {
  organizationId: "org_1",
  userId: "u_1",
  contactId: "ct_1",
  amountCents: 65000,
  currency: "MXN",
  method: "efectivo" as const,
  paidAt: new Date("2026-10-08T18:00:00.000Z"),
  note: null,
  paymentId: "mp_1",
};

beforeEach(() => {
  autoReceipt = false;
  contactRows = [{ name: "Lety", phone: "526641112233" }];
  createInvoice.mockClear();
});

describe("recibo automático de un pago manual", () => {
  it("apagado (lo de fábrica) no crea nada", async () => {
    expect(await issueManualPaymentReceipt(input)).toBeNull();
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it("encendido crea un recibo pagado, ligado al contacto, por el monto cobrado", async () => {
    autoReceipt = true;
    expect(await issueManualPaymentReceipt(input)).toEqual({ number: "R-0007" });
    const [org, inv] = createInvoice.mock.calls[0] as [string, Record<string, unknown>];
    expect(org).toBe("org_1");
    expect(inv).toMatchObject({
      docType: "recibo",
      status: "pagada",
      clientName: "Lety",
      contactId: "ct_1",
      createdByUserId: "u_1",
      items: [{ description: "Pago recibido", quantity: 1, unitCents: 65000 }],
    });
  });

  it("usa la nota como concepto cuando la hay", async () => {
    autoReceipt = true;
    await issueManualPaymentReceipt({ ...input, note: "Servicio A" });
    const inv = createInvoice.mock.calls[0]![1] as { items: { description: string }[] };
    expect(inv.items[0]!.description).toBe("Servicio A");
  });

  it("si el contacto ya no existe no crea nada ni lanza", async () => {
    autoReceipt = true;
    contactRows = [];
    expect(await issueManualPaymentReceipt(input)).toBeNull();
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it("un fallo del Facturador no se propaga (el pago ya quedó apuntado)", async () => {
    autoReceipt = true;
    createInvoice.mockRejectedValueOnce(new Error("bd caída"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await issueManualPaymentReceipt(input)).toBeNull();
    spy.mockRestore();
  });
});
