import { describe, expect, it } from "vitest";
import { asksAboutInsurance, mentionsInsurance } from "@/lib/insurance-question";

describe("asksAboutInsurance", () => {
  const si = [
    "Hola, ¿aceptan seguro de EE.UU.?",
    "trabajan con aseguradoras?",
    "mi seguro lo cubre?",
    "aceptan GNP",
    "do you take insurance?",
    "Quiero agendar, y ¿aceptan Seguro Médico?",
    "¿Tienen convenio con AXA?",
  ];
  for (const t of si) it(`sí: «${t}»`, () => expect(asksAboutInsurance(t)).toBe(true));

  const no = ["quiero una cita", "cuánto cuesta", "hola", "me aseguro de llegar temprano", "", null];
  for (const t of no) it(`no: «${t}»`, () => expect(asksAboutInsurance(t as string)).toBe(false));
});

describe("mentionsInsurance", () => {
  it("detecta si el negocio ya habló de seguros", () => {
    expect(mentionsInsurance("Aceptamos GNP y AXA")).toBe(true);
    expect(mentionsInsurance("Pago particular, efectivo o tarjeta")).toBe(false);
    expect(mentionsInsurance(null)).toBe(false);
  });
});
