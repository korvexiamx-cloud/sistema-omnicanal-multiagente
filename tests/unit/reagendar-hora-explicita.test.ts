import { describe, expect, it } from "vitest";
import { movesToExplicitTime } from "@/server/agenda/intents";
import { resolveExplicitChoice } from "@/server/agenda/choose-slot";

const tz = "America/Tijuana"; // UTC-7 en octubre
const FER = { id: "p_fer", name: "ELENA MARTINEZ" };
const o = (startUtc: string, label: string, professionalId: string) => ({ startUtc, label, professionalId });
// Hora local de Tijuana: 10:00 = 17:00Z; 17:00 = 00:00Z del día siguiente.
const jue10 = o("2026-10-08T17:00:00.000Z", "jue 8 oct, 10:00", FER.id);
const jue17 = o("2026-10-09T00:00:00.000Z", "jue 8 oct, 17:00", FER.id);
const vie17 = o("2026-10-10T00:00:00.000Z", "vie 9 oct, 17:00", FER.id);
const base = { timezone: tz, todayISO: "2026-10-07", people: [FER] };

describe("movesToExplicitTime", () => {
  it("pide mover la cita y ya dice la hora", () => {
    expect(movesToExplicitTime("Mejor cámbiala a las 5 pm")).toBe(true);
    expect(movesToExplicitTime("muévela a las 10:30")).toBe(true);
    expect(movesToExplicitTime("quiero cambiar mi cita a las 4 pm")).toBe(true);
  });

  it("solo pide moverla, sin hora: se sigue enseñando la lista", () => {
    expect(movesToExplicitTime("quiero cambiar mi cita")).toBe(false);
    expect(movesToExplicitTime("reagendar por favor")).toBe(false);
    expect(movesToExplicitTime("cámbiala")).toBe(false);
  });

  it("una hora suelta, sin pedir moverla, no entra en este camino", () => {
    expect(movesToExplicitTime("a las 5 pm")).toBe(false);
  });

  it("la hora que NO le sirve no cuenta como la elegida", () => {
    expect(movesToExplicitTime("no puedo a las 5, cámbiala")).toBe(false);
    expect(movesToExplicitTime("ya no puedo a las 3 pm, muévela")).toBe(false);
  });

  it("una pregunta no ordena nada", () => {
    expect(movesToExplicitTime("¿puedo cambiar mi cita a las 5 pm?")).toBe(false);
  });
});

describe("mover con la hora dicha: la decide la lista que se acaba de ofrecer", () => {
  it("una sola coincidencia se elige", () => {
    const r = resolveExplicitChoice({ ...base, offers: [jue10, jue17], text: "Mejor cámbiala a las 5 pm" });
    expect(r).toMatchObject({ kind: "chosen", offer: { startUtc: jue17.startUtc } });
  });

  it("la misma hora en dos días es ambigua: no se mueve a ciegas", () => {
    const r = resolveExplicitChoice({ ...base, offers: [jue17, vie17], text: "Mejor cámbiala a las 5 pm" });
    expect(r.kind).toBe("ambiguous");
  });

  it("una hora que no se ofreció no elige nada", () => {
    const r = resolveExplicitChoice({ ...base, offers: [jue10], text: "Mejor cámbiala a las 5 pm" });
    expect(r.kind).toBe("none");
  });
});
