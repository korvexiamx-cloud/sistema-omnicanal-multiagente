import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * «Se realizó la cita» con venta: lo que registra `registerSaleForBooking` (el cobro como pago manual y/o pasar al contacto
 * a CLIENTE) y que cada parte falla por separado sin tirar a la otra. La base y las piezas de abajo van simuladas.
 */

let bookingRow: { contactId: string | null } | undefined;
let leadRow: { id: string; stageId: string } | undefined;
let wonRow: { id: string } | undefined;
let selectCall = 0;

const createManualPayment = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, id: "mpay_1" }));
const moveLeadToStage = vi.fn(async (..._a: unknown[]) => ({ ok: true as const }));

vi.mock("@/lib/db", () => {
  const chain = (rows: () => unknown[]) => {
    const c: Record<string, unknown> = {};
    for (const m of ["from", "where", "orderBy"]) c[m] = () => c;
    c.limit = () => Promise.resolve(rows());
    return c;
  };
  return {
    getDb: () => ({
      select: () =>
        chain(() => {
          const n = selectCall++;
          if (n === 0) return bookingRow ? [bookingRow] : [];
          if (n === 1) return leadRow ? [leadRow] : [];
          return wonRow ? [wonRow] : [];
        }),
    }),
    schema: {
      booking: { contactId: "contactId", organizationId: "organizationId", id: "id" },
      lead: { id: "id", stageId: "stageId", organizationId: "organizationId", contactId: "contactId" },
      pipelineStage: { id: "id", organizationId: "organizationId", kind: "kind", position: "position" },
    },
  };
});
vi.mock("@/server/payments/manual", () => ({ createManualPayment: (...a: unknown[]) => createManualPayment(...a) }));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: (...a: unknown[]) => moveLeadToStage(...a) }));

const base = { organizationId: "org_1", userId: "u_1", bookingId: "bk_1" };

describe("registrar la venta al resolver una cita", () => {
  beforeEach(() => {
    selectCall = 0;
    bookingRow = { contactId: "ct_1" };
    leadRow = { id: "ld_1", stageId: "stg_interesado" };
    wonRow = { id: "stg_cliente" };
    createManualPayment.mockClear();
    moveLeadToStage.mockClear();
    createManualPayment.mockResolvedValue({ ok: true, id: "mpay_1" });
    moveLeadToStage.mockResolvedValue({ ok: true });
  });

  it("registra el cobro como pago manual del contacto de la cita, ligado a su servicio", async () => {
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({
      ...base,
      sale: { amountCents: 65000, method: "transferencia", note: "anticipo", leadItemId: "li_1" },
    });
    expect(res).toEqual({ paymentId: "mpay_1", movedToClient: false, errors: [] });
    expect(createManualPayment).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org_1", userId: "u_1", contactId: "ct_1", amountCents: 65000, method: "transferencia", note: "anticipo", leadItemId: "li_1" })
    );
    expect(moveLeadToStage).not.toHaveBeenCalled();
  });

  it("pasa al contacto a CLIENTE (la etapa ganada) con el dueño como autor", async () => {
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({ ...base, sale: { markClient: true } });
    expect(res).toEqual({ paymentId: null, movedToClient: true, errors: [] });
    expect(moveLeadToStage).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org_1", leadId: "ld_1", toStageId: "stg_cliente", actorUserId: "u_1", source: "dueno" })
    );
    expect(createManualPayment).not.toHaveBeenCalled();
  });

  it("si ya era CLIENTE no lo mueve otra vez (y no dispara nada de nuevo)", async () => {
    leadRow = { id: "ld_1", stageId: "stg_cliente" };
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({ ...base, sale: { markClient: true } });
    expect(res.movedToClient).toBe(true);
    expect(moveLeadToStage).not.toHaveBeenCalled();
  });

  it("cobro y cliente son independientes: si el cobro falla, igual pasa a CLIENTE y avisa cuál falló", async () => {
    createManualPayment.mockResolvedValue({ ok: false, error: "contact_not_found" } as never);
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({ ...base, sale: { amountCents: 1000, markClient: true } });
    expect(res.paymentId).toBeNull();
    expect(res.movedToClient).toBe(true);
    expect(res.errors).toEqual(["No se pudo registrar el cobro."]);
  });

  it("si pasar a CLIENTE falla, el cobro ya registrado se conserva y se avisa", async () => {
    moveLeadToStage.mockResolvedValue({ ok: false } as never);
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({ ...base, sale: { amountCents: 1000, markClient: true } });
    expect(res.paymentId).toBe("mpay_1");
    expect(res.movedToClient).toBe(false);
    expect(res.errors).toEqual(["No se pudo pasar al contacto a CLIENTE."]);
  });

  it("sin trato o sin etapa CLIENTE lo dice en vez de fallar callado", async () => {
    leadRow = undefined;
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({ ...base, sale: { markClient: true } });
    expect(res.movedToClient).toBe(false);
    expect(res.errors[0]).toMatch(/No se encontró el trato o la etapa CLIENTE/);
  });

  it("una cita sin contacto no puede registrar venta", async () => {
    bookingRow = { contactId: null };
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({ ...base, sale: { amountCents: 1000, markClient: true } });
    expect(res.errors[0]).toMatch(/no tiene un contacto/);
    expect(createManualPayment).not.toHaveBeenCalled();
    expect(moveLeadToStage).not.toHaveBeenCalled();
  });

  it("un monto en cero no registra pago", async () => {
    const { registerSaleForBooking } = await import("@/server/agenda/close-booking");
    const res = await registerSaleForBooking({ ...base, sale: { amountCents: 0 } });
    expect(res.paymentId).toBeNull();
    expect(createManualPayment).not.toHaveBeenCalled();
  });
});
