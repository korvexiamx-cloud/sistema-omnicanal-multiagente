import { describe, expect, it } from "vitest";
import { eventToInterval, planBlockSync, type ExistingBlock, type WantedBlock } from "@/server/agenda/gcal/import";
import { safeBack } from "@/server/agenda/gcal/connect";

const TZ = "America/Tijuana";

describe("eventToInterval", () => {
  it("evento con hora: duración en minutos", () => {
    const iv = eventToInterval(
      { id: "e1", start: { dateTime: "2026-10-09T16:00:00.000Z" }, end: { dateTime: "2026-10-09T17:30:00.000Z" } },
      TZ
    );
    expect(iv).toEqual({ startUtc: "2026-10-09T16:00:00.000Z", durationMinutes: 90 });
  });

  it("todo el día: de 00:00 a 00:00 en la zona del negocio", () => {
    const iv = eventToInterval({ id: "e2", start: { date: "2026-10-09" }, end: { date: "2026-10-10" } }, TZ);
    expect(iv?.durationMinutes).toBe(24 * 60);
    // 00:00 en Tijuana (UTC-7 en octubre) = 07:00Z
    expect(iv?.startUtc).toBe("2026-10-09T07:00:00.000Z");
  });

  it("no bloquea: cancelado, disponible (transparent) ni los eventos que creó el propio CRM", () => {
    const base = { start: { dateTime: "2026-10-09T16:00:00Z" }, end: { dateTime: "2026-10-09T17:00:00Z" } };
    expect(eventToInterval({ id: "a", status: "cancelled", ...base }, TZ)).toBeNull();
    expect(eventToInterval({ id: "b", transparency: "transparent", ...base }, TZ)).toBeNull();
    expect(eventToInterval({ id: "c", extendedProperties: { private: { crmBooking: "bk_1" } }, ...base }, TZ)).toBeNull();
  });

  it("descarta intervalos vacíos o inválidos", () => {
    expect(eventToInterval({ id: "d", start: { dateTime: "2026-10-09T16:00:00Z" }, end: { dateTime: "2026-10-09T16:00:00Z" } }, TZ)).toBeNull();
    expect(eventToInterval({ id: "e" }, TZ)).toBeNull();
  });
});

describe("planBlockSync", () => {
  const w = (professionalId: string, ref: string, startUtc: string, durationMinutes = 60): WantedBlock => ({
    professionalId,
    externalRef: ref,
    startUtc,
    durationMinutes,
  });
  const e = (id: string, professionalId: string, ref: string, startUtc: string, durationMinutes = 60): ExistingBlock => ({
    id,
    professionalId,
    externalRef: ref,
    startUtc,
    durationMinutes,
  });

  it("inserta lo nuevo, actualiza lo movido y quita lo que ya no está en Google", () => {
    const existing = [
      e("b1", "p1", "L:ev1", "2026-10-09T16:00:00.000Z"),
      e("b2", "p1", "L:ev2", "2026-10-09T18:00:00.000Z"),
      e("b3", "p1", "L:ev3", "2026-10-09T20:00:00.000Z"),
    ];
    const wanted = [
      w("p1", "L:ev1", "2026-10-09T16:00:00.000Z"), // igual
      w("p1", "L:ev2", "2026-10-09T19:00:00.000Z"), // movido
      w("p1", "L:ev4", "2026-10-10T16:00:00.000Z"), // nuevo
    ];
    const plan = planBlockSync(existing, wanted);
    expect(plan.insert.map((x) => x.externalRef)).toEqual(["L:ev4"]);
    expect(plan.update).toEqual([{ id: "b2", startUtc: "2026-10-09T19:00:00.000Z", durationMinutes: 60 }]);
    expect(plan.remove).toEqual(["b3"]);
  });

  it("un calendario de ubicación genera un bloque por persona, sin mezclarlas", () => {
    const wanted = [w("p1", "L:ev1", "2026-10-09T16:00:00.000Z"), w("p2", "L:ev1", "2026-10-09T16:00:00.000Z")];
    const plan = planBlockSync([e("b1", "p1", "L:ev1", "2026-10-09T16:00:00.000Z")], wanted);
    expect(plan.insert).toHaveLength(1);
    expect(plan.insert[0]?.professionalId).toBe("p2");
    expect(plan.remove).toEqual([]);
  });

  it("sin cambios no hace nada", () => {
    const plan = planBlockSync([e("b1", "p1", "L:ev1", "2026-10-09T16:00:00.000Z")], [w("p1", "L:ev1", "2026-10-09T16:00:00.000Z")]);
    expect(plan).toEqual({ insert: [], update: [], remove: [] });
  });
});

describe("safeBack", () => {
  it("solo rutas internas", () => {
    expect(safeBack("/miembros")).toBe("/miembros");
    expect(safeBack("//evil.com")).toBe("/");
    expect(safeBack("https://evil.com")).toBe("/");
    expect(safeBack(undefined)).toBe("/");
  });
});
