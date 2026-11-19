import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { simDb, warmUp } from "./harness";

/**
 * Panel de administración integrado, contra Postgres real en memoria (con la migración 0184): configuración cifrada de
 * Stripe, contabilidad, licencias, cobro idempotente por webhook y las dos rutas públicas.
 */

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/auth/service-status-cache", () => ({ invalidateServiceStatus: vi.fn() }));

const WEBHOOK = "whsec_" + "b".repeat(24);

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  await warmUp();
}, 180_000);

afterEach(() => {
  delete process.env.PLATFORM_ADMIN_API;
  delete process.env.PLATFORM_MODE;
});

let seq = 0;
async function seedOperatorAndClient() {
  const { db } = await simDb();
  const schema = await import("@/lib/db/schema");
  const n = ++seq;
  const opOrg = `org_op${n}`;
  const clOrg = `org_cl${n}`;
  const opUser = `usr_op${n}`;
  const clUser = `usr_cl${n}`;
  await db.insert(schema.user).values([
    { id: opUser, name: "Operador", email: `op${n}@example.com`, isSuperAdmin: true },
    { id: clUser, name: "Dueño", email: `dueno${n}@example.com` },
  ]);
  await db.insert(schema.organization).values([
    { id: opOrg, name: "Operador", slug: `op-${n}` },
    { id: clOrg, name: `Cliente ${n}`, slug: `cl-${n}`, status: "suspended" },
  ] as never);
  await db.insert(schema.member).values([
    { id: `mem_op${n}`, organizationId: opOrg, userId: opUser, role: "owner" },
    { id: `mem_cl${n}`, organizationId: clOrg, userId: clUser, role: "owner" },
  ] as never);
  return { db, schema, opOrg, clOrg };
}

describe("ajustes de plataforma y configuración de Stripe", () => {
  it("guarda cifrado: lo guardado en la base no contiene la llave en claro y se lee de vuelta", async () => {
    const { db, schema } = await simDb().then(async (x) => ({ ...x, schema: await import("@/lib/db/schema") }));
    const cfgMod = await import("@/server/admin/stripe-config");
    const key = "sk_test_" + "Z9".repeat(12);
    await cfgMod.saveStripeKey(key);
    await cfgMod.saveWebhookSecret(WEBHOOK);
    await cfgMod.saveEnabledPlans(["plan_a", "plan_b"]);
    const raw = await db.select().from(schema.platformSetting).where(eq(schema.platformSetting.key, "stripe_secret"));
    expect(JSON.stringify(raw)).not.toContain("Z9Z9");
    const cfg = await cfgMod.stripeConfig();
    expect(cfg).toMatchObject({ connected: true, mode: "test", webhookReady: true, planIds: ["plan_a", "plan_b"] });
    expect(cfg.keyHint).toBe(`${key.slice(0, 7)}…${key.slice(-4)}`);
    expect(cfg.keyHint).not.toContain(key);
    // Planes propios de un cliente: null = generales, [] = ninguno.
    expect(await cfgMod.clientPlanIds("org_x")).toBeNull();
    await cfgMod.saveClientPlans("org_x", []);
    expect(await cfgMod.clientPlanIds("org_x")).toEqual([]);
    await cfgMod.clearClientPlans("org_x");
    expect(await cfgMod.clientPlanIds("org_x")).toBeNull();
    await cfgMod.disconnectStripe();
    expect((await cfgMod.stripeConfig()).connected).toBe(false);
  });
});

describe("contabilidad", () => {
  it("oculta un pago sin borrarlo, suma por moneda y no permite ocultarlo dos veces", async () => {
    const { db, schema } = await simDb().then(async (x) => ({ ...x, schema: await import("@/lib/db/schema") }));
    const ledger = await import("@/server/admin/ledger");
    const now = new Date();
    const old = new Date(now.getTime() - 90 * 86_400_000);
    await db.insert(schema.stripePayment).values([
      { ref: "cs_1", organizationId: "org_L", orgName: "L", amountCents: 10000, currency: "MXN", paidAt: now },
      { ref: "cs_2", organizationId: "org_L", orgName: "L", amountCents: 5000, currency: "MXN", paidAt: old },
      { ref: "cs_3", organizationId: "org_M", orgName: "M", amountCents: 700, currency: "USD", paidAt: now },
    ]);
    const mxn = (await ledger.stripeTotalsByCurrency()).find((t) => t.currency === "MXN")!;
    expect(mxn).toMatchObject({ monthCents: 10000, allCents: 15000, count: 2 });
    expect((await ledger.stripePaymentsByClient()).find((c) => c.orgId === "org_L")).toMatchObject({ payments: 2, totalCents: 15000 });
    expect(await ledger.hideStripePayment("cs_3")).toBe(true);
    expect(await ledger.hideStripePayment("cs_3")).toBe(false);
    expect((await ledger.recentStripePayments()).map((p) => p.ref)).not.toContain("cs_3");
    // La fila se conserva: el webhook no puede volver a registrarlo.
    expect(await db.select().from(schema.stripePayment).where(eq(schema.stripePayment.ref, "cs_3"))).toHaveLength(1);
  });

  it("marca y desmarca el consumo de IA pagado de un mes, e ignora meses mal formados", async () => {
    const ledger = await import("@/server/admin/ledger");
    await ledger.toggleAiPaid("org_p", "2026-05", false);
    expect((await ledger.listAiPaid()).has("org_p|2026-05")).toBe(true);
    await ledger.toggleAiPaid("org_p", "2026-05", false); // repetir no duplica
    await ledger.toggleAiPaid("org_p", "2026-05", true);
    expect((await ledger.listAiPaid()).has("org_p|2026-05")).toBe(false);
    await ledger.toggleAiPaid("org_p", "mayo", false);
    expect([...(await ledger.listAiPaid())].some((k) => k.startsWith("org_p|mayo"))).toBe(false);
  });
});

describe("licencias de instancias", () => {
  it("guarda solo el hash, se consulta por clave, un pago extiende el vencimiento y regenerar invalida la anterior", async () => {
    const lic = await import("@/server/admin/licenses");
    const { db, schema } = await simDb().then(async (x) => ({ ...x, schema: await import("@/lib/db/schema") }));
    const { id, licenseKey } = await lic.createLicense({ name: "Instancia A", ownerName: "Persona", email: "a@example.com", trialDays: 10 });
    expect(licenseKey).toMatch(/^lic_[0-9a-f]{32}$/);
    const [row] = await db.select().from(schema.resellerLicense).where(eq(schema.resellerLicense.id, id));
    expect(JSON.stringify(row)).not.toContain(licenseKey);
    expect(row!.licenseHint).toBe(`lic_…${licenseKey.slice(-4)}`);
    expect((await lic.getLicenseByKey(licenseKey))?.id).toBe(id);
    expect(await lic.getLicenseByKey(`lic_${"0".repeat(32)}`)).toBeNull();

    expect(await lic.registerLicensePayment(id, 150000, "Transferencia", "")).toBe(true);
    expect(await lic.registerLicensePayment("rs_noexiste", 1, "x", "")).toBe(false);
    const after = await lic.getLicenseByKey(licenseKey);
    expect(after!.dueDate > row!.dueDate).toBe(true);

    const nueva = await lic.regenerateLicense(id);
    expect(nueva).not.toBe(licenseKey);
    expect(await lic.getLicenseByKey(licenseKey)).toBeNull();
    expect((await lic.getLicenseByKey(nueva!))?.id).toBe(id);
  });

  it("la ruta pública responde según el estado y limita el formato; apagada la capa, es 404", async () => {
    const lic = await import("@/server/admin/licenses");
    const { GET } = await import("@/app/api/license/[key]/route");
    const { licenseKey } = await lic.createLicense({ name: "Instancia B", ownerName: "P", email: "b@example.com", trialDays: 5 });
    const call = (key: string) => GET(new Request(`http://x/api/license/${key}?v=1.2.3`, { headers: { "x-real-ip": `10.0.0.${++seq}` } }), { params: Promise.resolve({ key }) });

    const ok = await call(licenseKey);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ status: "active", brand: { name: "Instancia B" } });
    expect((await lic.getLicenseByKey(licenseKey))?.lastVersion).toBe("1.2.3");
    expect((await call("lic_corta")).status).toBe(404);
    expect((await call(`lic_${"1".repeat(32)}`)).status).toBe(404);

    process.env.PLATFORM_ADMIN_API = "off";
    expect((await call(licenseKey)).status).toBe(404);
  });
});

describe("cobro en línea por el webhook de Stripe", () => {
  async function setup() {
    const s = await seedOperatorAndClient();
    const { createBillingPlan } = await import("@/server/admin/clients");
    const planId = await createBillingPlan(s.opOrg, { name: "Plan Pro", description: null, priceCents: 120000, currency: "MXN", billingCycle: "dias", durationDays: 30, maxUsers: 3, maxLocations: 2, maxAgents: 4 });
    const cfg = await import("@/server/admin/stripe-config");
    await cfg.saveWebhookSecret(WEBHOOK);
    return { ...s, planId };
  }

  const checkoutEvent = (id: string, ref: string, org: string, planId: string) => ({
    id,
    type: "checkout.session.completed",
    data: { object: { id: ref, mode: "payment", payment_status: "paid", amount_total: 139200, currency: "mxn", metadata: { org_id: org, plan_id: planId } } },
  });

  it("aplica el plan, registra el pago, reactiva, y repetir el evento o el cobro no duplica nada", async () => {
    const { db, schema, clOrg, planId } = await setup();
    const { handleStripeEvent } = await import("@/server/admin/stripe");

    await handleStripeEvent(checkoutEvent("evt_1", "cs_pay1", clOrg, planId));
    const [org] = await db.select().from(schema.organization).where(eq(schema.organization.id, clOrg));
    expect(org).toMatchObject({ status: "active", planCatalogItemId: planId, planAmountCents: 120000, maxUsers: 3, maxLocations: 2, maxAgents: 4 });
    const pays1 = await db.select().from(schema.clientPayment).where(eq(schema.clientPayment.organizationId, clOrg));
    expect(pays1).toHaveLength(1);
    expect(pays1[0]!.reference).toBe("cs_pay1");
    const due1 = org!.nextPaymentDueAt?.getTime();
    expect(due1).toBeGreaterThan(Date.now());
    expect(await db.select().from(schema.stripePayment).where(eq(schema.stripePayment.ref, "cs_pay1"))).toHaveLength(1);
    // Los pasos intermedios se limpian al terminar.
    expect(await db.select().from(schema.paymentStep).where(eq(schema.paymentStep.ref, "cs_pay1"))).toHaveLength(0);

    // Mismo evento reenviado, y otro evento del MISMO cobro: ni segundo pago ni vencimiento extendido otra vez.
    await handleStripeEvent(checkoutEvent("evt_1", "cs_pay1", clOrg, planId));
    await handleStripeEvent(checkoutEvent("evt_2", "cs_pay1", clOrg, planId));
    expect(await db.select().from(schema.clientPayment).where(eq(schema.clientPayment.organizationId, clOrg))).toHaveLength(1);
    const [again] = await db.select().from(schema.organization).where(eq(schema.organization.id, clOrg));
    expect(again!.nextPaymentDueAt?.getTime()).toBe(due1);
  });

  it("ignora lo que no es un pago único ya pagado y los eventos sin cliente", async () => {
    const { db, schema, clOrg, planId } = await setup();
    const { handleStripeEvent } = await import("@/server/admin/stripe");
    await handleStripeEvent({ id: "evt_n1", type: "checkout.session.completed", data: { object: { id: "cs_n1", mode: "subscription", payment_status: "paid", metadata: { org_id: clOrg, plan_id: planId } } } });
    await handleStripeEvent({ id: "evt_n2", type: "checkout.session.completed", data: { object: { id: "cs_n2", mode: "payment", payment_status: "unpaid", metadata: { org_id: clOrg } } } });
    await handleStripeEvent({ id: "evt_n3", type: "checkout.session.completed", data: { object: { id: "cs_n3", mode: "payment", payment_status: "paid", metadata: {} } } });
    await handleStripeEvent({ id: "evt_n4", type: "customer.created", data: { object: {} } });
    expect(await db.select().from(schema.stripePayment).where(eq(schema.stripePayment.organizationId, clOrg))).toHaveLength(0);
  });

  it("si el cobro falla a medias el evento queda reintentable (no se marca como atendido)", async () => {
    const { db, schema } = await setup();
    const { handleStripeEvent } = await import("@/server/admin/stripe");
    await expect(handleStripeEvent(checkoutEvent("evt_bad", "cs_bad", "org_no_existe", "plan_x"))).rejects.toThrow();
    expect(await db.select().from(schema.stripeEvent).where(eq(schema.stripeEvent.id, "evt_bad"))).toHaveLength(0);
  });

  it("la ruta del webhook exige firma válida, rechaza cuerpo ilegible y con la capa apagada es 404", async () => {
    const { clOrg, planId } = await setup();
    const { POST } = await import("@/app/api/stripe/webhook/route");
    const body = JSON.stringify(checkoutEvent("evt_route", "cs_route", clOrg, planId));
    const t = Math.floor(Date.now() / 1000);
    const sig = (b: string, secret = WEBHOOK) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${b}`).digest("hex")}`;
    const post = (b: string, signature: string | null) => POST(new Request("http://x/api/stripe/webhook", { method: "POST", body: b, headers: signature ? { "stripe-signature": signature } : {} }));

    expect((await post(body, null)).status).toBe(400);
    expect((await post(body, sig(body, "whsec_" + "c".repeat(24)))).status).toBe(400);
    expect((await post("no json", sig("no json"))).status).toBe(400);
    expect((await post(body, sig(body))).status).toBe(200);

    process.env.PLATFORM_MODE = "off";
    expect((await post(body, sig(body))).status).toBe(404);
  });
});

describe("planes con agentes de IA", () => {
  it("el plan guarda cuántos agentes incluye (mínimo 1 por omisión) y el cobro por defecto no lo pisa", async () => {
    const { schema, opOrg } = await seedOperatorAndClient();
    const clients = await import("@/server/admin/clients");
    const a = await clients.createBillingPlan(opOrg, { name: "Sin agentes definidos", description: null, priceCents: 1000, currency: "MXN", billingCycle: "mensual", durationDays: null, maxUsers: null, maxLocations: null });
    const b = await clients.createBillingPlan(opOrg, { name: "Con 5", description: null, priceCents: 2000, currency: "MXN", billingCycle: "mensual", durationDays: null, maxUsers: null, maxLocations: null, maxAgents: 5 });
    const plans = await clients.listBillingPlans(opOrg);
    expect(plans.find((p) => p.id === a)!.maxAgents).toBe(1);
    expect(plans.find((p) => p.id === b)!.maxAgents).toBe(5);
    // Editar sin mandar `maxAgents` no lo cambia.
    await clients.updateBillingPlan(opOrg, b, { name: "Con 5 (renombrado)", description: null, priceCents: 2000, currency: "MXN", billingCycle: "mensual", durationDays: null, maxUsers: null, maxLocations: null });
    expect((await clients.listBillingPlans(opOrg)).find((p) => p.id === b)!.maxAgents).toBe(5);
    expect(schema.billingPlan.maxAgents).toBeDefined();
  });
});
