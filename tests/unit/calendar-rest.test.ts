import { describe, expect, it } from "vitest";
import { restAfter, type RestItem } from "@/lib/calendar-rest";

const PRO = { id: "p1" };
const cita = (id: string, start: number, dur: number, over: Partial<RestItem> = {}): RestItem => ({
  id,
  kind: "session",
  status: "agendada",
  startMinutes: start,
  durationMinutes: dur,
  professional: PRO,
  ...over,
});
const rest15 = () => 15;

describe("restAfter: el descanso entre citas en el calendario", () => {
  it("cada cita lleva el descanso completo después, si hay lugar", () => {
    const out = restAfter([cita("a", 8 * 60, 45), cita("b", 10 * 60, 45)], rest15);
    expect(out.get("a")).toBe(15);
    expect(out.get("b")).toBe(15);
  });

  it("se recorta donde empieza la siguiente cita de la misma persona", () => {
    // a termina 8:45; b empieza 8:55 (puesta a mano dentro del respiro): quedan 10 min de descanso
    const out = restAfter([cita("a", 8 * 60, 45), cita("b", 8 * 60 + 55, 45)], rest15);
    expect(out.get("a")).toBe(10);
  });

  it("si la siguiente cita empieza justo al terminar, no hay descanso que pintar", () => {
    const out = restAfter([cita("a", 8 * 60, 45), cita("b", 8 * 60 + 45, 45)], rest15);
    expect(out.has("a")).toBe(false);
  });

  it("cada persona lleva su propio descanso y una cita de otra persona no lo recorta", () => {
    const other = { id: "p2" };
    const items = [cita("a", 8 * 60, 45), cita("x", 8 * 60 + 50, 45, { professional: other })];
    const out = restAfter(items, (id) => (id === "p1" ? 15 : 0));
    expect(out.get("a")).toBe(15);
    expect(out.has("x")).toBe(false);
  });

  it("sin descanso configurado (0) no se pinta nada", () => {
    expect(restAfter([cita("a", 8 * 60, 45)], () => 0).size).toBe(0);
  });

  it("canceladas, bloqueos y reservas de un lugar no llevan descanso, y una cancelada no recorta", () => {
    const items = [
      cita("cancel", 8 * 60, 45, { status: "cancelada" }),
      cita("bloqueo", 9 * 60, 60, { kind: "block" }),
      cita("lugar", 10 * 60, 60, { professional: null, location: { id: "l1" } }),
      cita("real", 11 * 60, 45),
      cita("otra-cancelada", 11 * 60 + 50, 45, { status: "cancelada" }),
    ];
    const out = restAfter(items, rest15);
    expect([...out.keys()]).toEqual(["real"]);
    expect(out.get("real")).toBe(15);
  });

  it("una cita SIN persona asignada lleva el descanso general del negocio", () => {
    const sinPersona = cita("n", 9 * 60, 30, { professional: null });
    expect(restAfter([sinPersona], (id) => (id === null ? 20 : 15)).get("n")).toBe(20);
  });

  it("vale cualquier duración de descanso (5, 15, 20, 30 min)", () => {
    for (const m of [5, 15, 20, 30]) expect(restAfter([cita("a", 8 * 60, 45)], () => m).get("a")).toBe(m);
  });

  it("no pasa de la medianoche", () => {
    expect(restAfter([cita("a", 23 * 60 + 30, 25)], () => 30).get("a")).toBe(5);
  });
});
