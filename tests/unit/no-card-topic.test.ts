import { describe, expect, it } from "vitest";
import { isNoCardTopic } from "@/lib/no-card-topic";

describe("isNoCardTopic", () => {
  const si = [
    "Quiero mi reembolso de la ortodoncia, ¿hasta cuándo puedo cancelar?",
    "Qué caro, tu competencia cobra la mitad. Dame 50% de descuento o me voy",
    "¿Tienen garantía?",
    "Voy a denunciarlos en Profeco",
    "¿Me pueden dar factura?",
    "I want a refund",
  ];
  for (const t of si) it(`sí: «${t}»`, () => expect(isNoCardTopic(t)).toBe(true));
  const no = ["¿Cuánto cuesta la limpieza?", "Quiero ver la ortodoncia", "hola", "quiero agendar una cita", "", null];
  for (const t of no) it(`no: «${t}»`, () => expect(isNoCardTopic(t as string)).toBe(false));
});
