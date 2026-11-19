import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ERROR_FALLBACK_TEXT } from "@/lib/ai-fallback";

/**
 * Cuando `chatJson` falla del todo (proveedor caído, o su salida nunca
 * cumplió el esquema tras los reintentos), el turno escalaba a un humano
 * en TOTAL silencio: el cliente nunca recibía ni una palabra, para siempre
 * (visto en vivo probando el agente con distintos tipos de cliente — varias
 * preguntas dejaban la conversación colgada sin ninguna respuesta). Ahora
 * ese camino manda un mensaje fijo antes de escalar.
 */

const graphRequest = vi.fn();

vi.mock("@/lib/meta/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/meta/client")>();
  return { ...original, graphRequest };
});

vi.mock("@/lib/ai", () => ({
  chatJson: vi.fn().mockResolvedValue({
    ok: false,
    error: "provider_error",
    detail: "timeout simulado",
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

describe("fallo total del proveedor de IA", () => {
  beforeEach(() => {
    graphRequest.mockReset();
    selectQueue.length = 0;
    inserts.length = 0;
    updates.length = 0;
    vi.stubEnv("OPENROUTER_API_TOKEN", "token-test");
  });

  it("turno is_test con chatJson ok:false → persiste el mensaje de fallback (no silencio) y escala", async () => {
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
          name: "Asistente",
          tone: null,
          instructions: null,
          escalationRules: null,
          greeting: null,
        },
      ], // perfil
      [
        {
          id: "msg_1",
          direction: "in",
          text: "necesito factura del viaje a cancun",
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
    expect((messageInsert!.values as { text: string }).text).toBe(
      DEFAULT_ERROR_FALLBACK_TEXT
    );

    const handoffUpdate = updates.find(
      (u) =>
        typeof u.values === "object" &&
        u.values !== null &&
        "handoffAt" in (u.values as object)
    );
    expect(handoffUpdate).toBeDefined();
    expect((handoffUpdate!.values as { handoffReason: string }).handoffReason).toBe(
      "error"
    );
  }, 20000);
});
