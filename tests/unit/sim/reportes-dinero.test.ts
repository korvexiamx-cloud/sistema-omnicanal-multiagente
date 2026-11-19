import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

async function base(name: string) {
  const sim = await createSim({ name });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const { eq, and } = await import("drizzle-orm");
  const conv = await sim.conversation();
  const [won] = await sim.db.select().from(schema.pipelineStage).where(and(eq(schema.pipelineStage.organizationId, sim.organizationId), eq(schema.pipelineStage.kind, "won")));
  const [stage0] = await sim.db.select().from(schema.pipelineStage).where(and(eq(schema.pipelineStage.organizationId, sim.organizationId), eq(schema.pipelineStage.kind, "open")));
  return { sim, schema, newId, conv, won: won!, stage0: stage0! };
}

describe("informes de dinero", () => {
  it("un lead que sale de «ganado» y vuelve a entrar cuenta UNA vez (cantidad e ingresos)", async () => {
    const e = await base("Ganados");
    const leadId = e.newId("lead");
    await e.sim.db.insert(e.schema.lead).values({
      id: leadId, organizationId: e.sim.organizationId, contactId: e.conv.contactId, stageId: e.won.id, amountCents: 40_000, currency: "MXN",
    } as never);
    const ev = (at: string, kind: "won" | "open") => ({
      id: e.newId("leadStageEvent"), organizationId: e.sim.organizationId, leadId, contactId: e.conv.contactId,
      fromStageId: null, toStageId: kind === "won" ? e.won.id : e.stage0.id, toStageName: "x", toStageKind: kind, occurredAt: new Date(at),
    });
    await e.sim.db.insert(e.schema.leadStageEvent).values([ev("2026-11-02T10:00:00Z", "won"), ev("2026-11-03T10:00:00Z", "open"), ev("2026-11-04T10:00:00Z", "won")] as never);

    const { getReportMetrics } = await import("@/server/reports/metrics");
    const m = await getReportMetrics(e.sim.organizationId, { since: new Date("2026-11-01T00:00:00Z"), until: new Date("2026-11-30T00:00:00Z") } as never);
    expect(m.totals.won).toBe(1);
    expect(m.totals.revenueCents).toBe(40_000);
  });

  it("ventas: el pago en línea con recibo automático no se suma dos veces", async () => {
    const e = await base("Ventas");
    const leadId = e.newId("lead");
    await e.sim.db.insert(e.schema.lead).values({ id: leadId, organizationId: e.sim.organizationId, contactId: e.conv.contactId, stageId: e.won.id } as never);
    const linkId = "plink_dup_1";
    await e.sim.db.insert(e.schema.paymentLink).values({
      id: e.newId("paymentLink"), organizationId: e.sim.organizationId, leadId, conversationId: e.conv.id ?? (e.conv as never as { conversationId: string }).conversationId,
      stripePaymentLinkId: linkId, url: "https://x.test", amountCents: 50_000, currency: "MXN", status: "paid", paidAt: new Date("2026-11-05T12:00:00Z"),
    } as never);
    const { createInvoice } = await import("@/server/invoices/service");
    await createInvoice(e.sim.organizationId, {
      docType: "recibo", status: "pagada", clientName: "Ana", clientTaxId: "", clientEmail: "", clientPhone: "", clientAddress: "",
      issueDate: new Date("2026-11-05T12:00:00Z"), dueDate: null, currency: "MXN",
      items: [{ description: "Pago", quantity: 1, unitCents: 50_000 }], discountCents: 0, taxRateBp: 0, paymentMethod: "Tarjeta (Stripe)",
      notes: `Generado automáticamente al confirmarse el pago en Stripe (${linkId}).`, createdByUserId: null,
    } as never);

    const { buildDataReport } = await import("@/server/reports/data");
    const r = await buildDataReport(e.sim.organizationId, "ventas", "2026-11-01", "2026-11-30");
    const cobrado = r!.summary.find((s) => s.label.startsWith("Cobrado"))!.value;
    expect(cobrado.replace(/[^\d.]/g, "")).toBe("500.00");
  });
});
