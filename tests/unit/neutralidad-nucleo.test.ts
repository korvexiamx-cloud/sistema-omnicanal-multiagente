import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Neutralidad del núcleo (Fase 1 del plan «instancia por cliente»).
 *
 * El núcleo del CRM no debe saber nada de un negocio concreto ni de un giro, y la marca del operador debe
 * ir saliendo del código hacia la configuración. Tres reglas:
 *  1. Ningún nombre de un negocio/cliente real en `src/` (ni en comentarios): los ejemplos son inventados.
 *  2. El núcleo no importa módulos de giro: solo `server/modules/runtime.ts` (que recibe el catálogo por tipo).
 *  3. Ninguna marca de operador concreta en `src/`.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const SRC = path.join(ROOT, "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|css)$/.test(e.name)) out.push(p);
  }
  return out;
}

const rel = (p: string) => path.relative(SRC, p).split(path.sep).join("/");
const files = walk(SRC).map((p) => ({ rel: rel(p), text: fs.readFileSync(p, "utf8") }));

describe("neutralidad del núcleo", () => {
  it("no nombra negocios ni personas reales de clientes", () => {
    const prohibido = /dent[aá]lite|hidrofuerza|mecatrion|melissa|fernanda/i;
    const hallazgos = files.filter((f) => prohibido.test(f.text)).map((f) => f.rel);
    expect(hallazgos).toEqual([]);
  });

  it("el núcleo no importa módulos de giro (solo el runtime de módulos)", () => {
    const permitidos = new Set(["server/modules/runtime.ts"]);
    const hallazgos = files
      .filter((f) => !f.rel.startsWith("modules/") && !permitidos.has(f.rel))
      .filter((f) => /from\s+["']@\/modules(\/|["'])/.test(f.text))
      .map((f) => f.rel);
    expect(hallazgos).toEqual([]);
  });

  it("el código no menciona la marca de ningún operador concreto", () => {
    const hallazgos = files.filter((f) => /korvex/i.test(f.text)).map((f) => f.rel);
    expect(hallazgos).toEqual([]);
  });
});
