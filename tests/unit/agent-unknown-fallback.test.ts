import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_UNKNOWN_FALLBACK_TEXT } from "@/lib/ai-fallback";

/**
 * Cuando el modelo responde ok (no hay fallo del proveedor) pero su acción
 * no trae NADA de texto visible ni siquiera tras el reintento de la guardia
 * "nunca quedarse en silencio" (insiste en action:"none" dos veces seguidas
 * — visto en vivo con "puedo llevar a mi perro al viaje?"), el turno se
 * quedaba sin mandar nada al cliente, para siempre. Ahora manda un texto
 * fijo y escala.
 */

const graphRequest = vi.fn();
const chatJsonMock = vi.fn();

vi.mock("@/lib/meta/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/meta/client")>();
  return { ...original, graphRequest };
});

vi.mock("@/lib/ai", () => ({
  chatJson: (...args: unknown[]) => chatJsonMock(...args),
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

describe("respaldo final cuando el modelo insiste en no decir nada", () => {
  beforeEach(() => {
    graphRequest.mockReset();
    chatJsonMock.mockReset();
    selectQueue.length = 0;
    inserts.length = 0;
    updates.length = 0;
    vi.stubEnv("OPENROUTER_API_TOKEN", "token-test");
  });

  it("action:none dos veces seguidas -> manda DEFAULT_UNKNOWN_FALLBACK_TEXT y escala", async () => {
    chatJsonMock.mockResolvedValue({
      ok: true,
      data: { action: "none" },
      raw: "{}",
    });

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
      [testConversation],
      [{ status: "active", suspendedReason: null, planAmountCents: 150000 }],
      [
        {
          id: "agp_1",
          organizationId: "org_1",
          enabled: false,
          name: "Asistente",
          tone: null,
          instructions: null,
          escalationRules: null,
          greeting: null,
          neverSilent: true,
          avoidRepeats: false,
        },
      ],
      [
        {
          id: "msg_1",
          direction: "in",
          text: "puedo llevar a mi perro al viaje?",
          createdAt: new Date(),
        },
      ],
      [],
      []
    );

    const { runAgentTurn } = await import("@/server/ai/pipeline");
    await runAgentTurn("cv_lab");

    expect(graphRequest).not.toHaveBeenCalled();
    // Se llamó chatJson dos veces: la principal + el reintento anti-silencio.
    expect(chatJsonMock.mock.calls.length).toBeGreaterThanOrEqual(2);

    const messageInsert = inserts.find(
      (i) =>
        typeof i.values === "object" &&
        i.values !== null &&
        (i.values as { direction?: string }).direction === "out"
    );
    expect(messageInsert).toBeDefined();
    expect((messageInsert!.values as { text: string }).text).toBe(
      DEFAULT_UNKNOWN_FALLBACK_TEXT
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
