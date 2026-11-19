import { describe, expect, it } from "vitest";
import { configForPerson, matchStaffTopics, parseStaffConfig } from "@/lib/staff-config";
import { parseNotifyConfig } from "@/lib/notify-config";
import { parseCustomMessages } from "@/lib/fixed-messages";

const ids = (text: string, cfg: ReturnType<typeof parseStaffConfig>) => matchStaffTopics(text, cfg).map((d) => d.id);

describe("modo staff por equipo y por persona", () => {
  const base = parseStaffConfig({
    teams: { ventas: ["servicios", "clientes_nuevos"] },
    people: { pro_ana: ["citas_hoy"] },
  });

  it("sin equipo ni personalización usa lo general", () => {
    const cfg = configForPerson(base, { proId: "pro_x", teamIds: [] });
    expect(ids("qué servicios hay", cfg)).toEqual(["servicios"]);
    expect(ids("citas de hoy", cfg)).toEqual(["citas_hoy"]);
  });

  it("un equipo personalizado limita a sus miembros", () => {
    const cfg = configForPerson(base, { proId: "pro_x", teamIds: ["ventas"] });
    expect(ids("qué servicios hay", cfg)).toEqual(["servicios"]);
    expect(ids("citas de hoy", cfg)).toEqual([]);
  });

  it("la persona gana sobre su equipo", () => {
    const cfg = configForPerson(base, { proId: "pro_ana", teamIds: ["ventas"] });
    expect(ids("citas de hoy", cfg)).toEqual(["citas_hoy"]);
    expect(ids("qué servicios hay", cfg)).toEqual([]);
  });

  it("varios equipos suman sus consultas", () => {
    const cfg = configForPerson(
      parseStaffConfig({ teams: { a: ["servicios"], b: ["citas_hoy"] } }),
      { proId: "p", teamIds: ["a", "b"] }
    );
    expect(ids("servicios", cfg)).toEqual(["servicios"]);
    expect(ids("citas de hoy", cfg)).toEqual(["citas_hoy"]);
  });
});

describe("configuraciones nuevas", () => {
  it("avisos: de fábrica avisan al propietario y a quien atiende", () => {
    const c = parseNotifyConfig(null);
    expect(c.booking).toMatchObject({ enabled: true, owner: true, assigned: true, teamIds: [], userIds: [] });
    expect(c.handoff.enabled).toBe(true);
  });

  it("avisos: una configuración inválida vuelve a lo de fábrica", () => {
    expect(parseNotifyConfig({ booking: { teamIds: "x" } }).booking.enabled).toBe(true);
  });

  it("mensajes propios: descarta lo inválido", () => {
    expect(parseCustomMessages([{ id: "a", title: "Ubicación", text: "Estamos en…" }])).toHaveLength(1);
    expect(parseCustomMessages([{ id: "a", title: "", text: "x" }])).toEqual([]);
    expect(parseCustomMessages(null)).toEqual([]);
  });
});
