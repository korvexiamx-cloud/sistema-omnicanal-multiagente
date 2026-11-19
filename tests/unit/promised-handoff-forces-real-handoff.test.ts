import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Integración de punta a punta: cuando el modelo devuelve action:"reply"
 * con un texto que promete conectar a un humano ("te voy a conectar con un
 * asesor..."), el turno tiene que forzar el handoff real -- no basta con
 * que lo diga. Visto en vivo, repetido: la conversación se quedaba "Sin
 * asignar" con la IA todavía activa mientras el cliente creía que ya lo
 * estaban atendiendo.
 */

const graphRequest = vi.fn();

vi.mock("@/lib/meta/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/meta/client")>();
  return { ...original, graphRequest };
});

vi.mock("@/lib/ai", () => ({
  chatJson: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      action: "reply",
      text: "Te voy a conectar con un asesor que puede ayudarte con paquetes que viajan en autobús.",
    },
    raw: "{}",
  }),
  isAiConfiguredForOrg: vi.fn().mockResolvedValue(true),
}));

const selectQueue: unknown[][] = [];
const inserts: { table: unknown; values: unknown }[] = [];
const updates: { table: unknown; values: unknown }[] = [];

function thenableChain(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "innerJoin", "where", "orderBy", "limit"]) {
    chain[m] = () => chain;
  }
  (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    Promise.resolve(rows).then(resolve);
  return chain;
}

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => thenableChain(selectQueue.shift() ?? []),
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        inserts.push({ table, values });
        const chain = {
          onConflictDoNothing: () => chain,
          returning: () => Promise.resolve([values]),
          then: (resolve: (v: unknown) => void) =>
            Promise.resolve([values]).then(resolve),
        };
        return chain;
      },
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: () => {
          updates.push({ table, values });
          const chain = {
            returning: () => Promise.resolve([{ id: "cv_real" }]),
            then: (resolve: (v: unknown) => void) =>
              Promise.resolve([{ id: "cv_real" }]).then(resolve),
          };
          return chain;
        },
      }),
    }),
  }),
  schema: new Proxy(
    {},
    {
      get: (_t, tableName) =>
        new Proxy(
          {},
          { get: (_t2, col) => `${String(tableName)}.${String(col)}` }
        ),
    }
  ),
}));

describe("promesa de conexion humana sin assign_agent/handoff real", () => {
  beforeEach(() => {
    graphRequest.mockReset();
    selectQueue.length = 0;
    inserts.length = 0;
    updates.length = 0;
    vi.stubEnv("OPENROUTER_API_TOKEN", "token-test");
  });

  it('action:"reply" que promete conectar con un asesor -> manda el texto Y fuerza el handoff real', async () => {
    const testConversation = {
      id: "cv_lab",
      organizationId: "org_1",
      contactId: "ct_lab",
      isTest: true,
      aiEnabled: true,
      handoffAt: null,
      handoffReason: null,
      lastInboundAt: new Date(),
    };
    selectQueue.push(
      [testConversation], // conversación
      [{ status: "active", suspendedReason: null, planAmountCents: 150000 }], // estado de servicio
      [
        {
          id: "agp_1",
          organizationId: "org_1",
          enabled: false,
          name: "Sofía",
          tone: null,
          instructions: null,
          escalationRules: null,
          greeting: null,
          neverSilent: true,
          avoidRepeats: false,
        },
      ], // perfil
      [
        {
          id: "msg_1",
          direction: "in",
          text: "tienen paquetes para viajar en autobus?",
          createdAt: new Date(),
        },
      ], // historial
      [], // kb
      [] // etapas
    );

    const { runAgentTurn } = await import("@/server/ai/pipeline");
    await runAgentTurn("cv_lab");

    expect(graphRequest).not.toHaveBeenCalled();

    const messageInsert = inserts.find(
      (i) =>
        typeof i.values === "object" &&
        i.values !== null &&
        (i.values as { direction?: string }).direction === "out"
    );
    expect(messageInsert).toBeDefined();
    expect((messageInsert!.values as { text: string }).text).toContain(
      "Te voy a conectar con un asesor"
    );

    const handoffUpdate = updates.find(
      (u) =>
        typeof u.values === "object" &&
        u.values !== null &&
        "handoffAt" in (u.values as object)
    );
    expect(handoffUpdate).toBeDefined();
    expect((handoffUpdate!.values as { handoffReason: string }).handoffReason).toBe(
      "modelo"
    );
  }, 20000);
});
