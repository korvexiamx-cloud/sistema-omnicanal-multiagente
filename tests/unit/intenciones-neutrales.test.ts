import { describe, expect, it } from "vitest";
import { asksForOtherSlots, declinesBooking, wantsToSchedule } from "@/server/agenda/schedule-intent";
import { wantsPaymentLink } from "@/lib/quick-intents";
import { asksForPrice } from "@/lib/price-intent";

/**
 * Los detectores de intención son del NÚCLEO: no saben de giros. Estas frases salen de varios tipos de negocio
 * (clínica, autos, restaurante, tienda, taller, inmobiliaria…) y fijan que «agendar» no se confunda con preguntar
 * por un producto o un lugar físico, sea cual sea el giro.
 */

describe("wantsToSchedule · sí es pedir una cita", () => {
  const si = [
    "quiero una cita",
    "quisiera agendar una consulta",
    "tienen espacio mañana?",
    "tienes disponibilidad esta semana",
    "tienen disponibilidad mañana",
    "hay espacio el viernes?",
    "tienen lugar hoy?",
    "hay horarios disponibles?",
    "tienen citas esta semana",
    "tienen disponibilidad?",
    "me pueden atender el viernes?",
    "cuando me pueden atender",
    "me das cita para hoy",
    "dame un turno",
    "necesito reservar una mesa para 4",
    "quiero agendar una prueba de manejo",
    "hay lugar para el sábado",
    "agéndame por favor",
    "necesito turno para el lunes",
  ];
  for (const t of si) it(`«${t}»`, () => expect(wantsToSchedule(t)).toBe(true));
});

describe("wantsToSchedule · NO es pedir una cita (producto, lugar físico, información)", () => {
  const no = [
    "tienen disponible el sedán 2020?",
    "hay disponibilidad del producto?",
    "tienen disponible la talla M?",
    "tienen disponibilidad de ese modelo",
    "tienen lugar para estacionar?",
    "hay espacio para estacionarse",
    "hay espacio en la bodega?",
    "tienen espacio de almacenamiento?",
    "tienen el horario de entrega?",
    "tienen horario de atención?",
    "quiero apartar el auto",
    "quiero apartar el vestido azul",
    "cuánto cuesta la cita",
    "quiero cancelar mi cita",
    "hola",
    "gracias",
  ];
  for (const t of no) it(`«${t}»`, () => expect(wantsToSchedule(t)).toBe(false));
});

describe("wantsPaymentLink", () => {
  const si = [
    "quiero pagar",
    "mándame el link de pago",
    "como pago?",
    "listo, mándame la liga",
    "envíame el link para pagar por favor",
    "lo quiero, cómo pago",
    "ya quiero pagarlo",
    "ya quiero pagarla",
    "ya quiero apartarlo",
  ];
  for (const t of si) it(`sí: «${t}»`, () => expect(wantsPaymentLink(t)).toBe(true));

  // Pedir datos bancarios o preguntar por una forma de pago NO es pedir el link: lo contesta el Conocimiento del negocio.
  const no = [
    "puedo pagar con tarjeta?",
    "no quiero pagar",
    "no voy a pagarlo",
    "aceptan transferencia?",
    "dónde deposito?",
    "pásame los datos para pagar",
    "cuánto cuesta",
  ];
  for (const t of no) it(`no: «${t}»`, () => expect(wantsPaymentLink(t)).toBe(false));
});

describe("asksForPrice", () => {
  const si = [
    "cuánto cuesta",
    "precio?",
    "a cómo el kilo",
    "qué precio tiene",
    "cuánto sale la limpieza",
    "cuánto me cobran por el servicio",
    "qué valor tiene",
    "en cuánto me lo dejan",
    "me cotizas",
    "precio del sedán 2020",
    // Pregunta el precio Y negocia: la pregunta sí cuenta.
    "Hola, cuánto cuesta la ortodoncia? Me parece carísimo, ¿me haces descuento?",
    "cuánto cuesta y si me hacen precio",
  ];
  for (const t of si) it(`sí: «${t}»`, () => expect(asksForPrice(t)).toBe(true));

  // Negociar no es preguntar cuánto cuesta: no se manda la ficha de precio.
  const no = [
    "qué horario tienen",
    "donde están",
    "hola buenas tardes",
    "los valores de la empresa",
    "Si no me bajas el precio me voy con la competencia",
    "y si pago todo de un jalón me hacen precio?",
    "¿me das un mejor precio?",
    "me rebajas el precio y te compro hoy",
    "tienen precio especial para mayoreo?",
  ];
  for (const t of no) it(`no: «${t}»`, () => expect(asksForPrice(t)).toBe(false));
});

describe("declinesBooking · se arrepiente en vez de contestar el menú", () => {
  const si = ["No, cancela todo, ya cambié de opinión", "mejor no", "olvídalo", "ya no quiero, gracias", "cancela por favor", "no gracias"];
  for (const t of si) it(`sí: «${t}»`, () => expect(declinesBooking(t)).toBe(true));
  const no = ["Bueno, pásame horarios para el sábado", "la limpieza", "el primero", "mañana a las 5", "Ortodoncia", ""];
  for (const t of no) it(`no: «${t}»`, () => expect(declinesBooking(t)).toBe(false));
});

describe("asksForOtherSlots · con horarios ofrecidos, pide OTROS", () => {
  const si = ["Bueno, pásame horarios para el sábado", "¿hay espacio el lunes?", "otros horarios por favor", "mejor otro día", "tienen disponibilidad mañana", "horarios del 12 de noviembre"];
  for (const t of si) it(`sí: «${t}»`, () => expect(asksForOtherSlots(t)).toBe(true));
  const no = ["el de las 10", "el segundo", "sí, ese", "10:00", "gracias", "mañana a las 5 me late"];
  for (const t of no) it(`no: «${t}»`, () => expect(asksForOtherSlots(t)).toBe(false));
});
