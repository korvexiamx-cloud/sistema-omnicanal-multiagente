import { describe, expect, it } from "vitest";
import { buildTsQuery, chunkText, keywordsForTurn, normalizeSearchText, searchKeywords } from "@/lib/kb-search";

describe("normalizar para buscar", () => {
  it("minúsculas, sin acentos y sin espacios de más", () => {
    expect(normalizeSearchText("  Servícío   A\nProfundo ")).toBe("servicio a profundo");
    expect(normalizeSearchText("Año ÑANDÚ")).toBe("ano nandu");
  });
});

describe("palabras clave de un mensaje", () => {
  it("quita relleno de chat, saludos y palabras de intención genérica", () => {
    expect(searchKeywords("Hola buenas tardes, ¿cuánto cuesta la membresía anual?")).toEqual(["membresia", "anual"]);
    expect(searchKeywords("hola, gracias")).toEqual([]);
    expect(searchKeywords("quisiera saber el precio del servicio B")).toEqual(["servicio"]);
  });

  it("quita acentos y repetidas, y respeta el orden", () => {
    expect(searchKeywords("Garantía, garantia y GARANTÍA de la membresía")).toEqual(["garantia", "membresia"]);
  });

  it("los números solo cuentan con 2 o más cifras (artículos, folios, años)", () => {
    expect(searchKeywords("artículo 14 de la ley 2024 y 3 meses")).toEqual(["articulo", "14", "ley", "2024", "meses"]);
  });

  it("respeta el tope de palabras", () => {
    const largo = Array.from({ length: 40 }, (_, i) => `palabra${i}`).join(" ");
    expect(searchKeywords(largo)).toHaveLength(12);
    expect(searchKeywords(largo, 3)).toHaveLength(3);
  });
});

describe("palabras clave del turno (seguimientos cortos)", () => {
  it("si el último mensaje ya trae al menos 2 palabras, bastan: es lo que preguntó ahora", () => {
    expect(keywordsForTurn("¿tienen membresía con descuentos?", ["me interesa el servicio B"])).toEqual(["membresia", "descuentos"]);
  });

  it("un seguimiento corto («¿y cuánto cuesta?») se completa con lo que dijo antes", () => {
    expect(keywordsForTurn("¿Y cuánto cuesta?", ["hola", "me interesa la membresía"])).toEqual(["membresia"]);
  });

  it("sin nada que buscar en ninguno, no hay palabras (no se consulta)", () => {
    expect(keywordsForTurn("gracias", ["hola", "ok"])).toEqual([]);
  });
});

describe("consulta de Postgres", () => {
  it("une con «o» y solo deja letras y números: el texto del cliente no mete operadores", () => {
    expect(buildTsQuery(["membresia", "anual"])).toBe("membresia | anual");
    expect(buildTsQuery(["a'); drop table kb_chunk;--", "x&y", "!z"])).toBe("adroptablekbchunk | xy | z");
  });

  it("sin palabras no hay consulta", () => {
    expect(buildTsQuery([])).toBeNull();
    expect(buildTsQuery(["&&&", "''"])).toBeNull();
  });
});

describe("troceado de una fuente", () => {
  const filas = Array.from({ length: 200 }, (_, i) => `Servicio: Servicio número ${i} | Precio: ${i * 10} | Duración: 45 min`).join("\n");

  it("no pierde nada: todas las líneas quedan en algún fragmento y ninguno pasa del máximo", () => {
    const chunks = chunkText(filas);
    const todo = chunks.join("\n");
    for (let i = 0; i < 200; i++) expect(todo).toContain(`Servicio número ${i} |`);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1400);
    expect(chunks.length).toBeGreaterThan(5);
  });

  it("una fila de tabla nunca se parte por la mitad", () => {
    const chunks = chunkText(filas);
    for (const c of chunks) {
      for (const linea of c.split("\n")) expect(linea).toMatch(/^Servicio: Servicio número \d+ \| Precio: \d+ \| Duración: 45 min$/);
    }
  });

  it("el texto de un PDF (líneas cortas) se junta en párrafos y se traslapa una línea corta", () => {
    const prosa = Array.from({ length: 80 }, (_, i) => `Línea ${i} de un documento extraído de un PDF con texto corrido.`).join("\n");
    const chunks = chunkText(prosa, { target: 400 });
    expect(chunks.length).toBeGreaterThan(3);
    // la última línea de un fragmento abre el siguiente
    const ultima = chunks[0]!.split("\n").pop()!;
    expect(chunks[1]!.startsWith(ultima)).toBe(true);
  });

  it("una línea larguísima se parte en pedazos de hasta el máximo", () => {
    const una = "palabra ".repeat(1000).trim();
    const chunks = chunkText(una);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1400);
  });

  it("vacío o solo espacios no produce fragmentos; un texto chico es UN fragmento", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("  \n \n")).toEqual([]);
    expect(chunkText("Un dato corto.")).toEqual(["Un dato corto."]);
  });

  it("respeta el tope de fragmentos por documento", () => {
    expect(chunkText(filas, { target: 100, maxChunks: 7 }).length).toBeLessThanOrEqual(7);
  });
});
