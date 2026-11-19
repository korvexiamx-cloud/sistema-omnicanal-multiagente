import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * El troceado y la búsqueda de fuentes por fragmentos. El SQL real (tsvector en español, índice GIN, ranking) se
 * comprobó contra un Postgres de verdad; aquí se fija la lógica de alrededor con la base simulada.
 */

let executeRows: Record<string, unknown>[] = [];
const executed: unknown[] = [];
const txOps: string[] = [];
let failTx = false;
let pendingEntries: { id: string; content: string | null; kind: string }[] = [];
let liveEntries: { entryId: string }[] = [];
let selectCall = 0;

vi.mock("@/lib/db", () => {
  const chain = (rows: () => unknown[]) => {
    const c: Record<string, unknown> = {};
    for (const m of ["from", "innerJoin", "leftJoin", "orderBy", "limit"]) c[m] = () => c;
    c.where = () => Promise.resolve(rows());
    return c;
  };
  return {
    getDb: () => ({
      execute: async (q: unknown) => {
        executed.push(q);
        return executeRows;
      },
      select: () => chain(() => (selectCall++ === 0 ? pendingEntries : liveEntries)),
      transaction: async (fn: (tx: unknown) => Promise<void>) => {
        if (failTx) throw new Error("boom");
        await fn({
          execute: async () => txOps.push("lock"),
          delete: () => ({ where: async () => txOps.push("delete") }),
          insert: () => ({ values: async (v: unknown[]) => txOps.push(`insert:${v.length}`) }),
          update: () => ({ set: () => ({ where: async () => txOps.push("mark") }) }),
        });
      },
    }),
    schema: {
      kbChunk: { kbEntryId: "kbEntryId" },
      kbEntry: { organizationId: "organizationId", id: "id", kind: "kind", content: "content", chunkedAt: "chunkedAt" },
      kbNocodbSource: { organizationId: "organizationId", kbEntryId: "kbEntryId", searchOnly: "searchOnly" },
    },
  };
});

describe("troceo de una entrada", () => {
  beforeEach(() => {
    txOps.length = 0;
    failTx = false;
  });

  it("bloquea la entrada, borra lo anterior, guarda los fragmentos en lotes y la marca como troceada", async () => {
    const { reindexEntry } = await import("@/server/kb/chunks");
    const filas = Array.from({ length: 1500 }, (_, i) => `Servicio: ${i} | Precio: ${i}`).join("\n");
    expect(await reindexEntry("org_1", "kb_1", filas)).toBe(true);
    expect(txOps[0]).toBe("lock");
    expect(txOps[1]).toBe("delete");
    expect(txOps.at(-1)).toBe("mark");
    const inserts = txOps.filter((o) => o.startsWith("insert:")).map((o) => Number(o.split(":")[1]));
    expect(inserts.length).toBeGreaterThanOrEqual(1);
    for (const n of inserts) expect(n).toBeLessThanOrEqual(500);
  });

  it("sin contenido solo borra y marca (una tabla en vivo queda lista sin fragmentos)", async () => {
    const { reindexEntry } = await import("@/server/kb/chunks");
    expect(await reindexEntry("org_1", "kb_1", null)).toBe(true);
    expect(txOps).toEqual(["lock", "delete", "mark"]);
  });

  it("si falla devuelve false y no lanza: nunca debe tumbar quien lo llama", async () => {
    failTx = true;
    const { reindexEntry } = await import("@/server/kb/chunks");
    expect(await reindexEntry("org_1", "kb_1", "algo")).toBe(false);
  });
});

describe("troceo de lo pendiente", () => {
  beforeEach(() => {
    txOps.length = 0;
    failTx = false;
    selectCall = 0;
    pendingEntries = [];
    liveEntries = [];
  });

  it("trocea las entradas sin trocear, deja sin fragmentos las tablas en vivo y no repite la revisión en 10 min", async () => {
    pendingEntries = [
      { id: "kb_pdf", kind: "pdf", content: "Texto del PDF" },
      { id: "kb_live", kind: "nocodb", content: "(tabla grande — se consulta en vivo)" },
    ];
    liveEntries = [{ entryId: "kb_live" }];
    const { ensureChunks } = await import("@/server/kb/chunks");
    const t0 = 1_000_000;
    expect(await ensureChunks("org_a", t0)).toBe(2);
    // El PDF se trocea (guarda fragmentos); la tabla en vivo solo se marca (sin insertar fragmentos).
    expect(txOps.filter((o) => o.startsWith("insert:"))).toHaveLength(1);
    expect(txOps.filter((o) => o === "mark")).toHaveLength(2);

    txOps.length = 0;
    expect(await ensureChunks("org_a", t0 + 60_000)).toBe(0);
    expect(txOps).toHaveLength(0);
    // Pasados los 10 min vuelve a revisar.
    selectCall = 0;
    pendingEntries = [];
    expect(await ensureChunks("org_a", t0 + 11 * 60_000)).toBe(0);
    expect(selectCall).toBeGreaterThan(0);
  });
});

describe("búsqueda de fragmentos", () => {
  beforeEach(() => {
    executeRows = [];
    executed.length = 0;
  });

  it("sin palabras clave ni siquiera consulta la base", async () => {
    const { searchChunks } = await import("@/server/kb/chunks");
    expect(await searchChunks("org_1", [])).toEqual([]);
    expect(await searchChunks("org_1", ["&&&"])).toEqual([]);
    expect(executed).toHaveLength(0);
  });

  it("devuelve los más relevantes y respeta el tope de fragmentos y el de texto", async () => {
    const f = (i: number, len: number) => ({ content: "x".repeat(len), entryId: `e${i}`, kind: "pdf", source: "a.pdf", rank: String(1 - i / 100) });
    executeRows = [f(0, 1000), f(1, 1000), f(2, 1000), f(3, 1000), f(4, 1000), f(5, 1000), f(6, 10)];
    const { searchChunks } = await import("@/server/kb/chunks");
    const out = await searchChunks("org_1", ["limpieza"], { limit: 6, maxChars: 3500 });
    // 1000 × 3 = 3000; el cuarto (4000) ya no cabe y se salta, pero el chiquito del final sí.
    expect(out.map((r) => r.entryId)).toEqual(["e0", "e1", "e2", "e6"]);
    expect(typeof out[0]!.rank).toBe("number");
    expect(executed).toHaveLength(1);
  });

  it("aunque el primero pase del presupuesto, se entrega (nunca se queda sin respuesta por un fragmento largo)", async () => {
    executeRows = [{ content: "y".repeat(5000), entryId: "e0", kind: "pdf", source: "a.pdf", rank: "1" }];
    const { searchChunks } = await import("@/server/kb/chunks");
    expect(await searchChunks("org_1", ["limpieza"], { maxChars: 3500 })).toHaveLength(1);
  });
});

describe("texto de fragmentos para el agente", () => {
  it("agrupa por fuente, en orden de relevancia, e indica que no se invente lo que no esté", async () => {
    const { renderFragments } = await import("@/server/kb/chunks");
    const text = renderFragments([
      { entryId: "1", kind: "csv", source: "precios.csv", content: "Limpieza: 650", rank: 1 },
      { entryId: "2", kind: "pdf", source: "guia.pdf", content: "Cada seis meses", rank: 0.9 },
      { entryId: "1", kind: "csv", source: "precios.csv", content: "Servicio B: 2800", rank: 0.8 },
    ]);
    expect(text).toContain("FRAGMENTOS DE TUS DOCUMENTOS");
    expect(text.indexOf("[Fuente: precios.csv]")).toBeLessThan(text.indexOf("[Fuente: guia.pdf]"));
    expect(text).toContain("Limpieza: 650\n…\nServicio B: 2800");
    expect(text).toContain("NO inventes");
    expect(renderFragments([])).toBe("");
  });
});
