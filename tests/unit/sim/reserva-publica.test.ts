import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/**
 * Reserva pública en línea contra la base REAL (PGlite con todas las migraciones): el enlace nace apagado, solo ve su
 * propio negocio, reserva por la misma vía del calendario (sin duplicar huecos) y respeta el bloqueo total de citas.
 */
async function firstSlot(link: import("@/server/agenda/public-booking").PublicLink) {
  const { publicSlots } = await import("@/server/agenda/public-booking");
  const days = await publicSlots(link, {});
  const day = days[0];
  expect(day, "la agenda por defecto debe tener huecos en los próximos 14 días").toBeTruthy();
  return { days, startUtc: day!.slots[0]!.startUtc };
}

describe("reserva pública · el enlace", () => {
  it("nace apagado, se enciende, y cambiar la llave invalida la anterior", async () => {
    const sim = await createSim({ name: "Enlace" });
    const { getLinkByKey, getLinkForOrg, saveLinkForOrg } = await import("@/server/agenda/public-booking");

    expect(await getLinkForOrg(sim.organizationId)).toBeNull();
    const created = await saveLinkForOrg(sim.organizationId, {});
    expect(created.enabled).toBe(false);
    expect(await getLinkByKey(created.linkKey)).toBeNull(); // apagado = no existe

    const on = await saveLinkForOrg(sim.organizationId, { enabled: true, title: "  Reserva  tu\ncita ", intro: "Hola" });
    expect(on.title).toBe("Reserva tu cita");
    expect((await getLinkByKey(on.linkKey))?.organizationId).toBe(sim.organizationId);

    const rotated = await saveLinkForOrg(sim.organizationId, { rotate: true });
    expect(rotated.linkKey).not.toBe(on.linkKey);
    expect(await getLinkByKey(on.linkKey)).toBeNull();
    expect(await getLinkByKey(rotated.linkKey)).not.toBeNull();
    expect(await getLinkByKey("no-es-una-llave")).toBeNull();
  });
});

describe("reserva pública · reservar", () => {
  it("agenda una cita real con contacto nuevo y no deja agendar el mismo hueco dos veces", async () => {
    const sim = await createSim({ name: "Reserva" });
    const schema = await import("@/lib/db/schema");
    const { and, eq } = await import("drizzle-orm");
    const { bookPublic, PublicBookingError, saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const link = await saveLinkForOrg(sim.organizationId, { enabled: true });
    const { startUtc } = await firstSlot(link);

    const done = await bookPublic(link, { name: "Ana  Pérez", phone: "+1 (809) 555-1234", startUtc, notes: "Primera vez" });
    expect(done.label).toBeTruthy();
    expect(done.calendarUrl).toContain("/api/public/calendar/");

    const contacts = await sim.db
      .select()
      .from(schema.contact)
      .where(and(eq(schema.contact.organizationId, sim.organizationId), eq(schema.contact.phone, "18095551234")));
    expect(contacts).toHaveLength(1);
    expect(contacts[0]!.name).toBe("Ana Pérez");
    expect(contacts[0]!.channel).toBe("whatsapp");

    const bookings = await sim.db.select().from(schema.booking).where(eq(schema.booking.contactId, contacts[0]!.id));
    expect(bookings).toHaveLength(1);
    expect(bookings[0]!.notes).toBe("Reserva en línea: Primera vez");
    expect(bookings[0]!.scheduledAt.toISOString()).toBe(new Date(startUtc).toISOString());

    // El mismo instante, otra persona: el hueco ya no existe → slot_taken, sin segunda cita.
    await expect(bookPublic(link, { name: "Luis", phone: "18095550000", startUtc })).rejects.toMatchObject({ code: "slot_taken" });
    // La misma persona otra vez: una cita activa por contacto.
    const later = (await firstSlot(link)).startUtc;
    await expect(bookPublic(link, { name: "Ana", phone: "18095551234", startUtc: later })).rejects.toBeInstanceOf(PublicBookingError);
    await expect(bookPublic(link, { name: "Ana", phone: "18095551234", startUtc: later })).rejects.toMatchObject({ code: "already_booked" });

    const all = await sim.db.select().from(schema.booking).where(eq(schema.booking.organizationId, sim.organizationId));
    expect(all.filter((b) => b.kind === "session")).toHaveLength(1);
  });

  it("el hueco ocupado desaparece de lo que se ofrece", async () => {
    const sim = await createSim({ name: "Huecos" });
    const { bookPublic, publicSlots, saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const link = await saveLinkForOrg(sim.organizationId, { enabled: true });
    const { startUtc } = await firstSlot(link);
    await bookPublic(link, { name: "Ana", phone: "18095551111", startUtc });
    const after = (await publicSlots(link, {})).flatMap((d) => d.slots.map((s) => s.startUtc));
    expect(after).not.toContain(startUtc);
  });

  it("valida teléfono y nombre, y no pisa el nombre de un contacto que ya existe", async () => {
    const sim = await createSim({ name: "Validar" });
    const schema = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const { newId } = await import("@/lib/db/ids");
    const { bookPublic, saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const link = await saveLinkForOrg(sim.organizationId, { enabled: true });
    const { startUtc } = await firstSlot(link);

    await expect(bookPublic(link, { name: "Ana", phone: "123", startUtc })).rejects.toMatchObject({ code: "invalid_phone" });
    await expect(bookPublic(link, { name: "A", phone: "18095551234", startUtc })).rejects.toMatchObject({ code: "invalid" });

    const existingId = newId("contact");
    await sim.db.insert(schema.contact).values({
      id: existingId, organizationId: sim.organizationId, channel: "whatsapp", waIdentity: "18095552222", phone: "18095552222",
      name: "Dr. Nombre Real", nameSource: "manual",
    } as never);
    await bookPublic(link, { name: "Otro Nombre", phone: "18095552222", startUtc });
    const [row] = await sim.db.select().from(schema.contact).where(eq(schema.contact.id, existingId));
    expect(row!.name).toBe("Dr. Nombre Real");
  });

  it("con el bloqueo total de citas no ofrece ni agenda nada", async () => {
    const sim = await createSim({ name: "Bloqueado" });
    const { upsertSettings } = await import("@/server/agenda/settings");
    const { bookPublic, publicSlots, saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const link = await saveLinkForOrg(sim.organizationId, { enabled: true });
    const { startUtc } = await firstSlot(link);
    await upsertSettings(sim.organizationId, { appointmentsBlocked: true });
    expect(await publicSlots(link, {})).toEqual([]);
    await expect(bookPublic(link, { name: "Ana", phone: "18095553333", startUtc })).rejects.toMatchObject({ code: "slot_taken" });
  });
});

describe("reserva pública · aislamiento entre negocios", () => {
  it("el enlace de un negocio solo crea contactos y citas en ese negocio", async () => {
    const a = await createSim({ name: "Negocio A" });
    const b = await createSim({ name: "Negocio B" });
    const schema = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const { bookPublic, saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const linkA = await saveLinkForOrg(a.organizationId, { enabled: true });
    await saveLinkForOrg(b.organizationId, { enabled: true });
    const { startUtc } = await firstSlot(linkA);
    await bookPublic(linkA, { name: "Ana", phone: "18095554444", startUtc });

    const inB = await a.db.select().from(schema.booking).where(eq(schema.booking.organizationId, b.organizationId));
    expect(inB.filter((x) => x.kind === "session")).toHaveLength(0);
    const contactsB = await a.db.select().from(schema.contact).where(eq(schema.contact.phone, "18095554444"));
    expect(contactsB.map((c) => c.organizationId)).toEqual([a.organizationId]);
  });
});

describe("reserva pública · API HTTP", () => {
  const ctx = (key: string) => ({ params: Promise.resolve({ key }) });
  const post = (body: unknown, ip = "9.9.9.9") =>
    new Request("http://localhost/api/public/booking/x", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify(body),
    });
  const get = (ip = "9.9.9.9") => new Request("http://localhost/api/public/booking/x", { headers: { "x-real-ip": ip } });

  it("llave desconocida o enlace apagado: 404 sin revelar nada", async () => {
    const sim = await createSim({ name: "Http404" });
    const { saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const slots = await import("@/app/api/public/booking/[key]/slots/route");
    const main = await import("@/app/api/public/booking/[key]/route");
    const off = await saveLinkForOrg(sim.organizationId, {});
    for (const key of ["x".repeat(32), off.linkKey, "corta"]) {
      expect((await main.GET(get("1.1.1.1"), ctx(key))).status).toBe(404);
      expect((await slots.GET(get("1.1.1.1"), ctx(key))).status).toBe(404);
      expect((await main.POST(post({}, "1.1.1.1"), ctx(key))).status).toBe(404);
    }
  });

  it("GET entrega opciones y huecos; POST reserva con 201 y un segundo intento sobre el mismo hueco responde 409", async () => {
    const sim = await createSim({ name: "HttpOk" });
    const { saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const slots = await import("@/app/api/public/booking/[key]/slots/route");
    const main = await import("@/app/api/public/booking/[key]/route");
    const link = await saveLinkForOrg(sim.organizationId, { enabled: true, title: "Reserva" });

    const opts = await (await main.GET(get("2.2.2.2"), ctx(link.linkKey))).json();
    expect(opts.title).toBe("Reserva");
    expect(opts.businessName).toBe("HttpOk");
    expect(JSON.stringify(opts)).not.toContain(sim.organizationId); // nunca se expone el id interno

    const { days } = await (await slots.GET(get("2.2.2.2"), ctx(link.linkKey))).json();
    const startUtc = days[0].slots[0].startUtc as string;

    const ok = await main.POST(post({ name: "Ana", phone: "18095550101", startUtc }, "2.2.2.3"), ctx(link.linkKey));
    expect(ok.status).toBe(201);
    expect((await ok.json()).calendarUrl).toContain("/api/public/calendar/");

    const taken = await main.POST(post({ name: "Luis", phone: "18095550102", startUtc }, "2.2.2.4"), ctx(link.linkKey));
    expect(taken.status).toBe(409);
    expect((await taken.json()).error.code).toBe("slot_taken");

    const bad = await main.POST(post({ name: "Luis", phone: "18095550103", startUtc: "mañana" }, "2.2.2.5"), ctx(link.linkKey));
    expect(bad.status).toBe(422);
  });

  it("el señuelo anti-bots no reserva nada y los topes de tasa responden 429", async () => {
    const sim = await createSim({ name: "HttpBots" });
    const schema = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const { saveLinkForOrg } = await import("@/server/agenda/public-booking");
    const main = await import("@/app/api/public/booking/[key]/route");
    const link = await saveLinkForOrg(sim.organizationId, { enabled: true });
    const startUtc = new Date(Date.now() + 5 * 86_400_000).toISOString();

    const bot = await main.POST(post({ name: "Bot", phone: "18095550200", startUtc, website: "http://spam" }, "3.3.3.3"), ctx(link.linkKey));
    expect(bot.status).toBe(201);
    const sessions = (await sim.db.select().from(schema.booking).where(eq(schema.booking.organizationId, sim.organizationId))).filter((b) => b.kind === "session");
    expect(sessions).toHaveLength(0);

    // Más de 3 intentos al día con el mismo teléfono: 429.
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await main.POST(post({ name: "Ana", phone: "18095550300", startUtc }, `4.4.4.${i}`), ctx(link.linkKey))).status);
    }
    expect(statuses.slice(3)).toEqual([429, 429]);
  });
});
