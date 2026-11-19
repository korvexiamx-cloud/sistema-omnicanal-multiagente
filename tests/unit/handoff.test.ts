import { describe, expect, it } from "vitest";
import { matchesHandoffIntent } from "@/server/ai/handoff";

describe("patrón de respaldo de handoff (FR-022 / SC-006)", () => {
  it.each([
    "quiero hablar con un humano",
    "¿puedo hablar con un asesor?",
    "necesito comunicarme con alguien",
    "quiero contactar a una persona real",
    "quiero hablar con alguien por favor",
    "me pasas a un asesor",
    "prefiero atención humana",
    "atencion humana por favor",
    "no necesito nada, pero quiero hablar con un asesor", // una cláusula con negación no anula la otra
    // Imperativo: así lo pide quien ya está molesto.
    "hablen con el gerente",
    "Quiero que me reembolsen mi reservación, hablen con el gerente",
    "llamen al encargado por favor",
    "háblenme con alguien ahora mismo",
    "comuníquenme con un supervisor",
  ])("dispara: %s", (text) => {
    expect(matchesHandoffIntent(text)).toBe(true);
  });

  it.each([
    "somos 4 personas", // el caso canónico que NO debe disparar
    "somos cuatro personas y queremos reservar",
    "¿tienen taladros?",
    "la persona que me atendió ayer fue amable",
    "mi humano favorito es mi hijo",
    "el asesor fiscal ya me cobró", // sin verbo de contacto ni "un asesor"
    "no quiero hablar con un asesor, prefiero que me contestes tú", // negación
    "no necesito hablar con una persona",
    "sin hablar con nadie, solo dime el precio",
    "¿hay alguien que hable inglés?", // «hable» sin una persona a quien contactar después
    "me llamó un asesor ayer y no me dijo nada",
  ])("NO dispara: %s", (text) => {
    expect(matchesHandoffIntent(text)).toBe(false);
  });
});
