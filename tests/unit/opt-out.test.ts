import { describe, expect, it } from "vitest";
import { isOptOut } from "@/server/ai/opt-out";

describe("isOptOut", () => {
  it("detecta bajas explícitas", () => {
    for (const t of [
      "Por favor ya no me escriban",
      "NO ME ESCRIBAN MÁS",
      "ya no me molesten",
      "no me contactes más por favor",
      "Deja de escribirme",
      "dejen de molestar",
      "déjenme en paz",
      "no quiero que me escriban",
      "Gracias, ya no me interesa",
      "ya no quiero nada",
      "ya no necesito el servicio",
      "stop",
      "BAJA",
    ]) {
      expect(isOptOut(t), t).toBe(true);
    }
  });

  it("NO confunde una objeción, una pausa o un cierre amable con una baja", () => {
    for (const t of [
      "no gracias",
      "lo voy a pensar",
      "por ahora no",
      "no me interesa tanto el servicio B, ¿tienen limpieza?",
      "está caro",
      "me interesa, ¿cuánto cuesta?",
      "Quiero servicio B",
      "no me escriban por llamada, mejor por aquí",
      "gracias, ya agendé",
      "no puedo ir mañana, ¿otro día?",
      "Cual es su politica de cancelacion si ya no quiero el servicio?",
      "¿qué pasa si ya no quiero el servicio?",
    ]) {
      expect(isOptOut(t), t).toBe(false);
    }
  });

  it("un párrafo largo no se trata como baja", () => {
    const largo = "Hola, ya no me interesa " + "x".repeat(200);
    expect(isOptOut(largo)).toBe(false);
  });

  it("vacío o nulo no es baja", () => {
    expect(isOptOut("")).toBe(false);
    expect(isOptOut(null)).toBe(false);
    expect(isOptOut(undefined)).toBe(false);
  });
});
