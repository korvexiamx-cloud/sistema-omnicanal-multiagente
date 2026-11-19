import { describe, expect, it } from "vitest";
import {
  HANDOFF_RULE_TEMPLATES,
  matchHandoffRule,
  normalizeForMatch,
  parseHandoffRules,
  type HandoffRule,
} from "@/lib/handoff-rules";

const rule = (over: Partial<HandoffRule> & Pick<HandoffRule, "id" | "phrases">): HandoffRule => ({
  name: over.id,
  message: "",
  enabled: true,
  ...over,
});

describe("normalizeForMatch", () => {
  it("quita acentos, signos y mayúsculas", () => {
    expect(normalizeForMatch("¡Apártamelo YA!")).toBe("apartamelo ya");
  });
});

describe("matchHandoffRule", () => {
  const rules = [
    rule({ id: "buy", phrases: ["lo quiero", "apartamelo", "como le hago para pagar"] }),
    rule({ id: "discount", phrases: ["descuento"] }),
    rule({ id: "off", phrases: ["queja"], enabled: false }),
  ];

  it("encuentra la frase sin importar acentos ni mayúsculas", () => {
    expect(matchHandoffRule("Me encantó, ¡LO QUIERO!", rules)?.id).toBe("buy");
    expect(matchHandoffRule("Apártamelo por favor", rules)?.id).toBe("buy");
    expect(matchHandoffRule("¿Cómo le hago para pagar?", rules)?.id).toBe("buy");
  });

  it("respeta el orden de la lista como prioridad", () => {
    expect(matchHandoffRule("lo quiero pero con descuento", rules)?.id).toBe("buy");
  });

  it("ignora las reglas apagadas y los mensajes sin coincidencia", () => {
    expect(matchHandoffRule("tengo una queja", rules)).toBeNull();
    expect(matchHandoffRule("¿qué incluye el paquete?", rules)).toBeNull();
    expect(matchHandoffRule("", rules)).toBeNull();
  });

  it("no toma una negación como petición", () => {
    expect(matchHandoffRule("no lo quiero", rules)).toBeNull();
    expect(matchHandoffRule("sin descuento está bien", rules)).toBeNull();
    expect(matchHandoffRule("no quiero descuento", rules)).toBeNull();
  });

  it("una cláusula afirmativa gana aunque otra niegue", () => {
    expect(matchHandoffRule("no quiero descuento, pero lo quiero", rules)?.id).toBe("buy");
  });

  it("exige palabras completas (una frase dentro de otra palabra no cuenta)", () => {
    const r = [rule({ id: "x", phrases: ["queja"] })];
    expect(matchHandoffRule("quejarse no sirve", r)).toBeNull();
    expect(matchHandoffRule("tengo una queja formal", r)?.id).toBe("x");
  });

  it("sin reglas no hace nada", () => {
    expect(matchHandoffRule("lo quiero", [])).toBeNull();
  });
});

describe("parseHandoffRules", () => {
  it("descarta lo inválido sin tumbar las demás", () => {
    const parsed = parseHandoffRules([
      { id: "a", name: "A", phrases: ["hola ya"], message: "", enabled: true },
      { id: "b", name: "B", phrases: [] },
      "basura",
      { id: "a", name: "Repetida", phrases: ["otra frase"] },
      { id: "c", name: "C", phrases: ["otra cosa"] },
    ]);
    expect(parsed.map((r) => r.id)).toEqual(["a", "c"]);
    expect(parsed[1]?.enabled).toBe(true);
    expect(parsed[1]?.message).toBe("");
  });

  it("lo que no es lista da lista vacía", () => {
    expect(parseHandoffRules(null)).toEqual([]);
    expect(parseHandoffRules({})).toEqual([]);
  });
});

describe("plantillas", () => {
  it("son neutrales y no repiten ids", () => {
    const ids = HANDOFF_RULE_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of HANDOFF_RULE_TEMPLATES) {
      expect(t.phrases.length).toBeGreaterThan(0);
    }
  });
});
