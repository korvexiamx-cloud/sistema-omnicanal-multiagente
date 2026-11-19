import { describe, expect, it } from "vitest";
import { canSee, type Viewer } from "@/server/inbox/access";
import { pickTurn } from "@/server/inbox/assign";
import { isManager } from "@/lib/roles";

const agente: Viewer = { userId: "u1", restricted: true, teamIds: ["t1"] };
const admin: Viewer = { userId: "u9", restricted: false, teamIds: [] };

describe("isManager", () => {
  it("propietario y administrador administran; el agente no", () => {
    expect(isManager("owner")).toBe(true);
    expect(isManager("admin")).toBe(true);
    expect(isManager("member")).toBe(false);
    expect(isManager(undefined)).toBe(false);
  });
});

describe("canSee: qué conversaciones ve cada quien", () => {
  it("administrador ve todo", () => {
    expect(canSee(admin, { assignedUserId: "otro", assignedTeamId: null })).toBe(true);
  });
  it("un agente ve las suyas", () => {
    expect(canSee(agente, { assignedUserId: "u1", assignedTeamId: null })).toBe(true);
  });
  it("un agente NO ve las de otro agente, ni siquiera si son de su equipo", () => {
    expect(canSee(agente, { assignedUserId: "u2", assignedTeamId: "t1" })).toBe(false);
  });
  it("un agente ve las de su equipo sin agente puesto, no las de otro equipo", () => {
    expect(canSee(agente, { assignedUserId: null, assignedTeamId: "t1" })).toBe(true);
    expect(canSee(agente, { assignedUserId: null, assignedTeamId: "t2" })).toBe(false);
  });
  it("un agente ve las que nadie tomó", () => {
    expect(canSee(agente, { assignedUserId: null, assignedTeamId: null })).toBe(true);
  });
});

describe("pickTurn: rotación por turnos", () => {
  const ids = ["a", "b", "c"];
  it("recorre la lista en orden y vuelve a empezar", () => {
    expect([0, 1, 2, 3, 4].map((t) => pickTurn(ids, t))).toEqual(["a", "b", "c", "a", "b"]);
  });
  it("con un solo agente siempre le toca a él", () => {
    expect(pickTurn(["solo"], 7)).toBe("solo");
  });
});
