import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Drizzle aplica una migración SOLO si su `when` es mayor al de la última ya
 * aplicada en la base. Si una entrada nueva trae un `when` menor (p. ej. porque
 * una anterior se fijó a mano a una fecha futura), el migrador la SALTA en
 * silencio: el código ya espera la columna/tabla y el servidor responde 500.
 */
describe("drizzle/meta/_journal.json", () => {
  const journal = JSON.parse(
    readFileSync(path.join(process.cwd(), "drizzle/meta/_journal.json"), "utf-8")
  ) as { entries: { idx: number; tag: string; when: number }[] };

  it("cada migración tiene un `when` estrictamente mayor al de la anterior", () => {
    const problems: string[] = [];
    for (let i = 1; i < journal.entries.length; i++) {
      const prev = journal.entries[i - 1]!;
      const cur = journal.entries[i]!;
      if (cur.when <= prev.when) {
        problems.push(`${cur.tag} (when=${cur.when}) no es mayor que ${prev.tag} (when=${prev.when})`);
      }
    }
    expect(problems).toEqual([]);
  });
});
