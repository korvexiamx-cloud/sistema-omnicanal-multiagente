import { describe, expect, it } from "vitest";
import { buildTranslator } from "@/lib/i18n-dom";
import { DICT_EN } from "@/lib/i18n-dict-en";

describe("traductor del DOM con textos largos", () => {
  const tr = buildTranslator(DICT_EN);

  it("un correo de 10,000 caracteres pasa sin trabarse y sin cambiar", () => {
    const base = "Asunto: Recibiste $5.245 USD\n\nCada vez le tengo que explicar menos. 12 de oct. ";
    const long = base.repeat(Math.ceil(10_000 / base.length));
    const t = performance.now();
    expect(tr(long)).toBe(long);
    expect(performance.now() - t).toBeLessThan(200);
  });

  it("una frase corta de la interfaz sigue traduciéndose", () => {
    expect(tr("Bandeja")).not.toBe("Bandeja");
  });
});
