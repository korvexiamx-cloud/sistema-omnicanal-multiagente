import { describe, expect, it } from "vitest";
import { extractFichaFromText, fichaPatch } from "@/lib/ficha-extract";
import {
  DEFAULT_POST_SERVICE_MESSAGE,
  postServiceDue,
  renderPostServiceMessage,
} from "@/lib/post-service";
import { closedHoursNotice, openStatus } from "@/lib/open-hours";
import { singleItemMentioned, wantsPaymentLink } from "@/lib/quick-intents";
import { buildHandoffSummary } from "@/server/ai/memory";

describe("Ficha por código (4)", () => {
  it("correo, teléfono, nombre y presupuesto dichos con todas sus letras", () => {
    expect(extractFichaFromText("Mi correo es ana.lopez@gmail.com")).toEqual({ correo: "ana.lopez@gmail.com" });
    expect(extractFichaFromText("Mi cel es 686 123 4567")).toEqual({ telefono: "6861234567" });
    expect(extractFichaFromText("Me llamo ana lópez y quiero una cita")).toEqual({ nombre: "Ana López" });
    expect(extractFichaFromText("Soy Carlos, busco algo de unos 2 millones")).toMatchObject({
      nombre: "Carlos",
      presupuesto: 2_000_000,
    });
  });

  it("no toma por nombre lo que no lo es", () => {
    expect(extractFichaFromText("soy alérgico a la penicilina")).toEqual({});
    expect(extractFichaFromText("Soy de Ciudad A")).toEqual({});
    expect(extractFichaFromText("soy mecánico")).toEqual({});
    expect(extractFichaFromText("quiero una cita con Marta")).toEqual({});
  });

  it("no toma un año ni un número cualquiera por teléfono o presupuesto", () => {
    expect(extractFichaFromText("quiero cita el 12 de octubre de 2026")).toEqual({});
    expect(extractFichaFromText("somos 3 personas")).toEqual({});
  });

  it("el nombre no pisa uno que ya se sabe; lo demás se actualiza solo si cambió", () => {
    expect(fichaPatch({ nombre: "Ana", presupuesto: 3_000_000 }, { nombre: "Ana María", presupuesto: 3000000 })).toEqual({});
    expect(fichaPatch({ nombre: "Ana", presupuesto: 4_000_000 }, { presupuesto: 3000000 })).toEqual({
      nombre: "Ana",
      presupuesto: 4_000_000,
    });
  });
});

describe("mensaje después de la cita (6)", () => {
  const endsAt = new Date("2026-10-12T20:00:00Z");

  it("toca 2 horas después de terminar y deja de tocar pasado un día", () => {
    expect(postServiceDue(endsAt, new Date("2026-10-12T21:30:00Z"))).toBe(false);
    expect(postServiceDue(endsAt, new Date("2026-10-12T22:05:00Z"))).toBe(true);
    expect(postServiceDue(endsAt, new Date("2026-10-14T00:00:00Z"))).toBe(false);
  });

  it("llena {nombre} y {servicio}; sin nombre no deja huecos", () => {
    expect(renderPostServiceMessage(null, { nombre: "Mario", servicio: "Servicio A" })).toContain("Mario");
    expect(renderPostServiceMessage(null, { nombre: "Mario", servicio: "Servicio A" })).toContain("Servicio A");
    const sinNombre = renderPostServiceMessage("¡Hola {nombre}! ¿Cómo te fue con {servicio}?", { nombre: null, servicio: null });
    expect(sinNombre).toBe("¡Hola! ¿Cómo te fue con tu cita?");
    expect(DEFAULT_POST_SERVICE_MESSAGE).toContain("{nombre}");
  });
});

describe("aviso fuera de horario al escalar (7)", () => {
  const hours = {
    mon: [{ start: "10:00", end: "18:00" }],
    tue: [{ start: "10:00", end: "18:00" }],
    wed: [{ start: "10:00", end: "18:00" }],
    thu: [{ start: "10:00", end: "18:00" }],
    fri: [{ start: "10:00", end: "18:00" }],
    sat: [{ start: "10:00", end: "14:00" }],
  };
  const TZ = "America/Tijuana";
  // 12 oct 2026 es lunes. UTC-7 en Mexicali.
  const at = (isoLocal: string) => new Date(`${isoLocal}-07:00`);

  it("abierto en horario", () => {
    expect(openStatus(hours, TZ, at("2026-10-12T11:00:00"))).toEqual({ open: true });
    expect(closedHoursNotice(openStatus(hours, TZ, at("2026-10-12T11:00:00")))).toBeNull();
  });

  it("de madrugada: abre hoy a las 10:00", () => {
    const s = openStatus(hours, TZ, at("2026-10-12T07:00:00"));
    expect(s).toMatchObject({ open: false, next: { when: "today", time: "10:00" } });
    expect(closedHoursNotice(s)).toContain("hoy a las 10:00");
  });

  it("después de cerrar: abre mañana", () => {
    const s = openStatus(hours, TZ, at("2026-10-13T19:30:00"));
    expect(s).toMatchObject({ open: false, next: { when: "tomorrow", dayName: "miércoles", time: "10:00" } });
    expect(closedHoursNotice(s)).toContain("mañana miércoles a las 10:00");
  });

  it("sábado tarde: abre el lunes", () => {
    const s = openStatus(hours, TZ, at("2026-10-17T16:00:00"));
    expect(s).toMatchObject({ open: false, next: { when: "later", dayName: "lunes", time: "10:00" } });
    expect(closedHoursNotice(s)).toContain("el lunes a las 10:00");
  });

  it("sin horario conocido, aviso genérico", () => {
    expect(closedHoursNotice({ open: false, next: null })).toContain("fuera de horario");
  });
});

describe("resumen del escalado por código (8)", () => {
  it("junta último mensaje, datos, lo mostrado y lo pendiente", () => {
    const t = buildHandoffSummary({
      lastClientText: "quiero hablar con alguien",
      ficha: { presupuesto: 3000000, ciudad: "Ciudad A" },
      shown: ["Casa en Los Naranjos"],
      pendingQuestion: "¿Te gustaría agendar una visita?",
    });
    expect(t).toContain("quiero hablar con alguien");
    expect(t).toContain("presupuesto: 3000000");
    expect(t).toContain("Casa en Los Naranjos");
    expect(t).toContain("¿Te gustaría agendar una visita?");
  });

  it("sin datos no inventa", () => {
    expect(buildHandoffSummary({})).toBe("Sin mensajes todavía.");
  });
});

describe("precio por código (3)", () => {
  const items = [
    { id: "a", name: "Producto Alfa 100", available: true },
    { id: "b", name: "Producto Beta 200", available: true },
    { id: "c", name: "Limpieza", available: true },
    { id: "d", name: "Servicio A profunda", available: true },
    { id: "e", name: "Producto Gamma", available: false },
  ];

  it("el único artículo nombrado", () => {
    expect(singleItemMentioned("¿cuánto cuesta el Producto Alfa 100?", items)?.id).toBe("a");
  });

  it("varios o ninguno: decide el modelo", () => {
    expect(singleItemMentioned("precio del alfa y del crv", items)).toBeNull();
    expect(singleItemMentioned("¿cuánto cuesta el Producto Gamma?", items)).toBeNull();
    expect(singleItemMentioned("¿cuánto cuesta?", items)).toBeNull();
  });

  it("el nombre más específico gana si contiene al otro", () => {
    expect(singleItemMentioned("precio del servicio A profunda", items)?.id).toBe("d");
  });

  it("si mezcla otra cosa (descuento, financiamiento, cita), decide el modelo", () => {
    expect(singleItemMentioned("¿cuánto cuesta el Producto Alfa 100 a meses?", items)).toBeNull();
    expect(singleItemMentioned("precio del Producto Alfa 100 y quiero agendar", items)).toBeNull();
  });
});

describe("link de pago por código (9)", () => {
  it.each(["quiero pagar", "ya quiero pagar", "mándame el link", "pásame el link de pago", "¿cómo pago?", "dónde pago"])("%s", (t) => {
    expect(wantsPaymentLink(t)).toBe(true);
  });

  it.each([
    "¿puedo pagar en efectivo?",
    "¿aceptan tarjeta?",
    "¿tienen meses sin intereses?",
    "quiero cancelar y que me devuelvan mi pago",
    "hola",
  ])("%s NO es pedir el link", (t) => {
    expect(wantsPaymentLink(t)).toBe(false);
  });
});
