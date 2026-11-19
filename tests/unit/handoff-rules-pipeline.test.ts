import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Reglas de traspaso del negocio, de punta a punta en el turno del agente: si el mensaje del cliente trae una frase de
 * una regla activa, el CÓDIGO manda el aviso fijo y escala SIN llamar al modelo. Sin reglas, el turno sigue igual.
 */

const graphRequest = vi.fn();
const chatJson = vi.fn();

vi.mock("@/lib/meta/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/meta/client")>();
  return { ...original, graphRequest };
});

vi.mock("@/lib/ai", () => ({
  chatJson,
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
  (chain as { then: unknown }).then = (resolve: (v: unknown) => void) => Promise.resolve(rows).then(resolve);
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
          then: (resolve: (v: unknown) => void) => Promise.resolve([values]).then(resolve),
        };
        return chain;
      },
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: () => {
          updates.push({ table, values });
          const chain = {
            returning: () => Promise.resolve([{ id: "cv_real", isTest: true }]),
            then: (resolve: (v: unknown) => void) => Promise.resolve([{ id: "cv_real", isTest: true }]).then(resolve),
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
        new Proxy({}, { get: (_t2, col) => `${String(tableName)}.${String(col)}` }),
    }
  ),
}));

let seq = 0;

function queueTurn(clientText: string, handoffRules: unknown) {
  seq += 1;
  const cv = `cv_lab_${seq}`;
  selectQueue.push(
    [
      {
        id: cv,
        organizationId: "org_1",
        contactId: "ct_lab",
        channel: "telegram",
        isTest: true,
        aiEnabled: true,
        handoffAt: null,
        handoffReason: null,
        lastInboundAt: new Date(),
      },
    ],
    [{ status: "active", suspendedReason: null, planAmountCents: 150000 }],
    [
      {
        id: "agp_1",
        organizationId: "org_1",
        enabled: false,
        name: "Agente",
        tone: null,
        instructions: null,
        escalationRules: null,
        greeting: null,
        neverSilent: true,
        avoidRepeats: false,
        handoffRules,
      },
    ],
    [{ id: `msg_${seq}`, direction: "in", text: clientText, createdAt: new Date() }],
    [],
    []
  );
  return cv;
}

describe("reglas de traspaso del negocio en el turno del agente", () => {
  beforeEach(() => {
    graphRequest.mockReset();
    chatJson.mockReset();
    chatJson.mockResolvedValue({ ok: true, data: { action: "reply", text: "respuesta del modelo" }, raw: "{}" });
    selectQueue.length = 0;
    inserts.length = 0;
    updates.length = 0;
    vi.stubEnv("OPENROUTER_API_TOKEN", "token-test");
  });

  it("una frase de una regla activa escala por código, con el aviso del negocio y sin llamar al modelo", async () => {
    const cv = queueTurn("Me encantó, lo quiero. ¿Cómo lo aparto?", [
      {
        id: "buy",
        name: "Quiere comprar",
        phrases: ["lo quiero"],
        message: "¡Perfecto! Ahora te atiende una persona del equipo por este mismo chat.",
        enabled: true,
      },
    ]);

    const { runAgentTurn } = await import("@/server/ai/pipeline");
    await runAgentTurn(cv);

    expect(chatJson).not.toHaveBeenCalled();
    const out = inserts.find((i) => (i.values as { direction?: string }).direction === "out");
    expect((out!.values as { text: string }).text).toBe(
      "¡Perfecto! Ahora te atiende una persona del equipo por este mismo chat."
    );
    const handoff = updates.find((u) => "handoffAt" in (u.values as object));
    expect(handoff).toBeDefined();
    expect((handoff!.values as { handoffReason: string }).handoffReason).toBe("cliente");
  }, 20000);

  it("con el aviso vacío manda el aviso de siempre del sistema", async () => {
    const cv = queueTurn("quiero un descuento", [
      { id: "d", name: "Descuento", phrases: ["descuento"], message: "", enabled: true },
    ]);
    const { runAgentTurn } = await import("@/server/ai/pipeline");
    await runAgentTurn(cv);

    expect(chatJson).not.toHaveBeenCalled();
    const out = inserts.find((i) => (i.values as { direction?: string }).direction === "out");
    expect((out!.values as { text: string }).text.length).toBeGreaterThan(10);
    expect(updates.some((u) => "handoffAt" in (u.values as object))).toBe(true);
  }, 20000);

  it("sin reglas, o con la regla apagada, el turno sigue por el modelo", async () => {
    const cv = queueTurn("lo quiero", [{ id: "buy", name: "Compra", phrases: ["lo quiero"], message: "", enabled: false }]);
    const { runAgentTurn } = await import("@/server/ai/pipeline");
    await runAgentTurn(cv);

    expect(chatJson).toHaveBeenCalled();
    expect(updates.some((u) => "handoffAt" in (u.values as object))).toBe(false);
  }, 20000);
});
