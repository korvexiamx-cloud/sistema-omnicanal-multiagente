import { beforeEach, describe, expect, it, vi } from "vitest";
import { assignChannel, createAgent, deleteAgent, getAgentsOverview } from "@/server/agents/service";
import { CHANNEL_ORDER } from "@/lib/channels";

// BD falsa: cada `await` de una consulta saca el siguiente resultado de la cola (en el orden en que se esperan).
const db = vi.hoisted(() => ({ queue: [] as unknown[][], ops: [] as { op: string; arg?: unknown }[] }));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "from", "where", "limit", "orderBy", "returning"]) builder[m] = () => builder;
  for (const m of ["insert", "update", "delete"]) {
    builder[m] = () => {
      db.ops.push({ op: m });
      return builder;
    };
  }
  builder.values = (v: unknown) => {
    db.ops.push({ op: "values", arg: v });
    return builder;
  };
  builder.set = (v: unknown) => {
    db.ops.push({ op: "set", arg: v });
    return builder;
  };
  builder.onConflictDoUpdate = (v: unknown) => {
    db.ops.push({ op: "onConflictDoUpdate", arg: v });
    return builder;
  };
  (builder as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve(db.queue.shift() ?? []);
  return { ...actual, getDb: () => builder };
});

const agent = (over: Record<string, unknown>) => ({
  id: "agp_main",
  organizationId: "org_1",
  isPrimary: true,
  enabled: true,
  name: "Zoé",
  createdAt: new Date("2026-01-01"),
  ...over,
});

beforeEach(() => {
  db.queue = [];
  db.ops = [];
});

describe("agentes del negocio: resumen", () => {
  it("un canal sin asignación usa el principal; uno asignado, su agente; ningún canal queda sin agente", async () => {
    db.queue = [
      [agent({}), agent({ id: "agp_2", isPrimary: false, name: "Ventas", enabled: false })], // agentes
      [{ channel: "instagram", agentId: "agp_2" }], // asignaciones
      [{ maxAgents: 2 }], // plan
    ];
    const ov = await getAgentsOverview("org_1");
    expect(ov.channelAgent.instagram).toBe("agp_2");
    expect(ov.channelAgent.whatsapp).toBe("agp_main");
    expect(Object.keys(ov.channelAgent).sort()).toEqual([...CHANNEL_ORDER].sort());
    const main = ov.agents.find((a) => a.isPrimary)!;
    const ventas = ov.agents.find((a) => !a.isPrimary)!;
    expect(ventas.channels).toEqual(["instagram"]);
    expect(main.channels).not.toContain("instagram");
    // Cada canal lo atiende UN solo agente.
    const all = ov.agents.flatMap((a) => a.channels);
    expect(new Set(all).size).toBe(all.length);
    expect(ov.canCreate).toBe(false);
    expect(ov.maxAgents).toBe(2);
  });

  it("una asignación a un agente que ya no existe cae al principal", async () => {
    db.queue = [[agent({})], [{ channel: "telegram", agentId: "agp_borrado" }], [{ maxAgents: 3 }]];
    const ov = await getAgentsOverview("org_1");
    expect(ov.channelAgent.telegram).toBe("agp_main");
    expect(ov.canCreate).toBe(true);
  });

  it("el mínimo de agentes es 1 aunque la columna diga menos", async () => {
    db.queue = [[agent({})], [], [{ maxAgents: 0 }]];
    const ov = await getAgentsOverview("org_1");
    expect(ov.maxAgents).toBe(1);
    expect(ov.canCreate).toBe(false);
  });
});

describe("crear y borrar agentes", () => {
  it("con el plan de 1 agente no deja crear otro", async () => {
    db.queue = [[{ maxAgents: 1 }], [{ n: 1 }]];
    const r = await createAgent("org_1", "Ventas");
    expect(r).toMatchObject({ ok: false, code: "limit", maxAgents: 1 });
    expect(db.ops.some((o) => o.op === "insert")).toBe(false);
  });

  it("con lugar, crea uno EXTRA y apagado (nunca otro principal)", async () => {
    db.queue = [[{ maxAgents: 2 }], [{ n: 1 }], [agent({})]];
    const r = await createAgent("org_1", "  Soporte  ");
    expect(r.ok).toBe(true);
    const v = db.ops.find((o) => o.op === "values")!.arg as Record<string, unknown>;
    expect(v).toMatchObject({ organizationId: "org_1", name: "Soporte", isPrimary: false, enabled: false });
  });

  it("no repite nombre", async () => {
    db.queue = [[{ maxAgents: 3 }], [{ n: 1 }], [agent({ name: "Ventas", isPrimary: false })]];
    const r = await createAgent("org_1", "ventas");
    expect(r).toMatchObject({ ok: false, code: "name_taken" });
  });

  it("el principal no se borra; uno extra sí", async () => {
    db.queue = [[agent({})]];
    expect(await deleteAgent("org_1", "agp_main")).toMatchObject({ ok: false, code: "primary" });
    expect(db.ops.some((o) => o.op === "delete")).toBe(false);

    db.queue = [[agent({ id: "agp_2", isPrimary: false })]];
    expect(await deleteAgent("org_1", "agp_2")).toEqual({ ok: true });
    expect(db.ops.some((o) => o.op === "delete")).toBe(true);

    db.queue = [[]];
    expect(await deleteAgent("org_1", "agp_ajeno")).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("asignar un canal a un agente", () => {
  it("rechaza un canal que no existe", async () => {
    expect(await assignChannel("org_1", "fax", "agp_2")).toMatchObject({ ok: false, code: "bad_channel" });
  });

  it("un agente de otro negocio (o inexistente) no se puede asignar", async () => {
    db.queue = [[]];
    expect(await assignChannel("org_1", "instagram", "agp_ajeno")).toMatchObject({ ok: false, code: "not_found" });
    expect(db.ops.some((o) => o.op === "insert")).toBe(false);
  });

  it("a un agente extra: UNA fila por canal (si ya había, la reemplaza)", async () => {
    db.queue = [[agent({ id: "agp_2", isPrimary: false })]];
    expect(await assignChannel("org_1", "instagram", "agp_2")).toEqual({ ok: true });
    const v = db.ops.find((o) => o.op === "values")!.arg as Record<string, unknown>;
    expect(v).toMatchObject({ organizationId: "org_1", channel: "instagram", agentProfileId: "agp_2" });
    expect(db.ops.some((o) => o.op === "onConflictDoUpdate")).toBe(true);
  });

  it("al principal o a «ninguno»: se quita la fila y el canal usa el principal", async () => {
    db.queue = [[agent({})]];
    expect(await assignChannel("org_1", "whatsapp", "agp_main")).toEqual({ ok: true });
    expect(db.ops.some((o) => o.op === "delete")).toBe(true);
    expect(db.ops.some((o) => o.op === "insert")).toBe(false);

    db.ops = [];
    expect(await assignChannel("org_1", "whatsapp", null)).toEqual({ ok: true });
    expect(db.ops.some((o) => o.op === "delete")).toBe(true);
  });
});

describe("SQL de la resolución por canal", () => {
  it("el fragmento del JOIN referencia las columnas de la conversación y no mete valores sueltos", async () => {
    const { PgDialect } = await import("drizzle-orm/pg-core");
    const { schema } = await import("@/lib/db");
    const { agentIdForChannelSql, agentCondition } = await import("@/server/agents/resolve");
    const d = new PgDialect();
    const q = d.sqlToQuery(agentIdForChannelSql(schema.conversation.organizationId, schema.conversation.channel));
    expect(q.sql).toContain('"conversation"."organization_id"');
    expect(q.sql).toContain('"conversation"."channel"');
    expect(q.sql).toContain("from agent_channel");
    expect(q.sql).toMatch(/order by ap\.is_primary desc/);
    expect(q.params).toEqual([]);

    // Por canal con valores: parametrizado (nada de concatenar el id de la organización).
    const c = d.sqlToQuery(agentCondition("org_1", { channel: "instagram" }));
    expect(c.params).toEqual(expect.arrayContaining(["org_1", "instagram"]));
    expect(c.sql).not.toContain("org_1");
    // Sin selector: el principal.
    const p = d.sqlToQuery(agentCondition("org_1"));
    expect(p.sql).toContain('"is_primary"');
  });
});

describe("tope de agentes (administrador)", () => {
  it("nunca baja de 1 y devuelve si el cliente existe", async () => {
    const { updateClientMaxAgents } = await import("@/server/admin/clients");
    db.queue = [[{ id: "org_1" }]];
    expect(await updateClientMaxAgents("org_1", 0)).toBe(true);
    const set = db.ops.find((o) => o.op === "set")!.arg as { maxAgents: number };
    expect(set.maxAgents).toBe(1);

    db.ops = [];
    db.queue = [[{ id: "org_1" }]];
    await updateClientMaxAgents("org_1", 3.9);
    expect((db.ops.find((o) => o.op === "set")!.arg as { maxAgents: number }).maxAgents).toBe(3);

    db.queue = [[]];
    expect(await updateClientMaxAgents("org_x", 2)).toBe(false);
  });
});
