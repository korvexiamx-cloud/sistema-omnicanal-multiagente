import { describe, expect, it } from "vitest";
import {
  buildConfirmationTemplate,
  CONFIRMATION_MAX_LENGTH,
  DEFAULT_CANCEL_TEMPLATE,
  DEFAULT_RESCHEDULE_TEMPLATE,
  defaultWizardState,
  DEFAULT_CONFIRMATION_TEMPLATE,
  DEFAULT_WIZARD_STATE,
  effectiveTemplate,
  normalizeConfirmationTemplate,
  renderConfirmation,
  SAMPLE_CONFIRMATION_DATA,
} from "@/lib/booking-confirmation";

describe("renderConfirmation — plantilla por defecto", () => {
  it("con todos los datos muestra cada línea", () => {
    const t = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, SAMPLE_CONFIRMATION_DATA);
    expect(t).toContain("¡Tu cita está confirmada, Laura!");
    expect(t).toContain("📋 Servicio: Asesoría inicial");
    expect(t).toContain("📅 Fecha: Miércoles 7 de octubre");
    expect(t).toContain("🕐 Hora: 4:00 p.m.");
    expect(t).toContain("👤 Te atiende: Elena Martínez");
    expect(t).toContain("📍 Lugar: Sucursal Centro");
    expect(t).toContain("🧭 Dirección: Av. Principal #123, local 4");
    expect(t).toContain("🗺️ Google Maps: https://maps.google.com/?q=Sucursal+Centro");
    expect(t).toContain("🍎 Apple Maps: https://maps.apple.com/?q=Sucursal+Centro");
    expect(t).toContain("🔗 Enlace: https://meet.example.com/abc");
    expect(t).toContain("avísanos por aquí");
  });

  it("omite las líneas cuyo dato no existe (cita presencial sin enlace ni mapa)", () => {
    const t = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, {
      ...SAMPLE_CONFIRMATION_DATA,
      mapa_google: null,
      mapa_apple: null,
      enlace: "",
    });
    expect(t).not.toContain("Enlace");
    expect(t).not.toContain("Maps");
    expect(t).toContain("Lugar:");
  });

  it("sin nombre la frase queda limpia, no «confirmada, !»", () => {
    const t = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { ...SAMPLE_CONFIRMATION_DATA, nombre: null });
    expect(t.split("\n")[0]).toBe("✅ ¡Tu cita está confirmada!");
  });

  it("no deja más de una línea en blanco seguida", () => {
    const t = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { nombre: "Ana", fecha: "Lunes", hora: "10:00" });
    expect(t).not.toMatch(/\n{3,}/);
    expect(t.endsWith("aquí.")).toBe(true);
  });
});

describe("renderConfirmation — mapas", () => {
  it("solo Google: sale la línea de Google y no la de Apple", () => {
    const t = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, {
      ...SAMPLE_CONFIRMATION_DATA,
      mapa_apple: null,
    });
    expect(t).toContain("Google Maps:");
    expect(t).not.toContain("Apple Maps");
  });

  it("una plantilla antigua con {mapa} sigue funcionando", () => {
    expect(renderConfirmation("Mapa: {mapa}", { mapa: "https://x" })).toBe("Mapa: https://x");
  });
});

describe("renderConfirmation — plantillas del negocio", () => {
  it("acepta {variable} y {{variable}}", () => {
    expect(renderConfirmation("Hola {nombre}, {{fecha}} a las {hora}", SAMPLE_CONFIRMATION_DATA)).toBe(
      "Hola Laura, Miércoles 7 de octubre a las 4:00 p.m."
    );
  });

  it("una variable desconocida cuenta como vacía y su línea se omite", () => {
    expect(renderConfirmation("Hola\nPrecio: {precio}", SAMPLE_CONFIRMATION_DATA)).toBe("Hola");
  });

  it("texto sin variables se conserva tal cual", () => {
    expect(renderConfirmation("Te esperamos 😊", {})).toBe("Te esperamos 😊");
  });
});

describe("normalizeConfirmationTemplate / effectiveTemplate", () => {
  it("vacío o espacios → null (= plantilla por defecto)", () => {
    expect(normalizeConfirmationTemplate("   ")).toBeNull();
    expect(normalizeConfirmationTemplate(null)).toBeNull();
    expect(effectiveTemplate(null)).toBe(DEFAULT_CONFIRMATION_TEMPLATE);
    expect(effectiveTemplate("  ")).toBe(DEFAULT_CONFIRMATION_TEMPLATE);
  });

  it("recorta al largo máximo", () => {
    expect(normalizeConfirmationTemplate("a".repeat(CONFIRMATION_MAX_LENGTH + 50))!.length).toBe(
      CONFIRMATION_MAX_LENGTH
    );
  });
});

describe("buildConfirmationTemplate (asistente)", () => {
  it("con las casillas por defecto reproduce los datos de la plantilla por defecto", () => {
    const t = buildConfirmationTemplate(DEFAULT_WIZARD_STATE);
    for (const key of ["servicio", "fecha", "hora", "profesional", "lugar", "direccion", "mapa_google", "mapa_apple", "enlace"]) {
      expect(t).toContain(`{${key}}`);
    }
    expect(t).toContain("{nombre}");
  });

  it("respeta casillas apagadas, sin emojis y saludo propio", () => {
    const t = buildConfirmationTemplate({
      ...DEFAULT_WIZARD_STATE,
      emojis: false,
      usarNombre: false,
      saludo: "Cita confirmada",
      incluir: { ...DEFAULT_WIZARD_STATE.incluir, mapaGoogle: false, mapaApple: false, enlace: false, profesional: false },
      cierre: "Llega 10 minutos antes.",
    });
    expect(t.split("\n")[0]).toBe("Cita confirmada");
    expect(t).not.toContain("{mapa_google}");
    expect(t).not.toContain("{mapa_apple}");
    expect(t).not.toContain("{profesional}");
    expect(t).not.toMatch(/[✅📋📅🕐]/u);
    expect(t.endsWith("Llega 10 minutos antes.")).toBe(true);
  });

  it("lo que arma el asistente se renderiza con datos reales", () => {
    const t = renderConfirmation(buildConfirmationTemplate(DEFAULT_WIZARD_STATE), SAMPLE_CONFIRMATION_DATA);
    expect(t).toContain("Servicio: Asesoría inicial");
  });
});

describe("mensajes de reagendamiento y cancelación", () => {
  it("cada tipo tiene su plantilla por defecto", () => {
    expect(effectiveTemplate(null, "reschedule")).toBe(DEFAULT_RESCHEDULE_TEMPLATE);
    expect(effectiveTemplate("  ", "cancel")).toBe(DEFAULT_CANCEL_TEMPLATE);
    expect(effectiveTemplate(null)).toBe(DEFAULT_CONFIRMATION_TEMPLATE);
    expect(effectiveTemplate("Hola {nombre}", "cancel")).toBe("Hola {nombre}");
  });

  it("el de reagendamiento avisa que se movió y trae el nuevo horario", () => {
    const t = renderConfirmation(DEFAULT_RESCHEDULE_TEMPLATE, SAMPLE_CONFIRMATION_DATA);
    expect(t).toContain("Tu cita se movió, Laura");
    expect(t).toContain("Hora: 4:00 p.m.");
  });

  it("el de cancelación no lleva lugar ni enlace y omite lo que no existe", () => {
    const t = renderConfirmation(DEFAULT_CANCEL_TEMPLATE, { ...SAMPLE_CONFIRMATION_DATA, profesional: null });
    expect(t).toContain("Tu cita fue cancelada, Laura.");
    expect(t).not.toContain("Con:");
    expect(t).not.toContain("Enlace");
  });

  it("el asistente arma el saludo de cada tipo", () => {
    const re = buildConfirmationTemplate(defaultWizardState("reschedule"), "reschedule");
    expect(re).toContain("¡Tu cita se movió, {nombre}!");
    const ca = buildConfirmationTemplate(defaultWizardState("cancel"), "cancel");
    expect(ca).toContain("Tu cita fue cancelada, {nombre}.");
    expect(ca).not.toContain("{enlace}");
    expect(ca).toContain("Cuando quieras agendar de nuevo");
  });
});

describe("«Agregar a mi calendario» en los mensajes de cita", () => {
  it("la confirmación, el reagendado y la cancelación por defecto llevan su línea de calendario", async () => {
    const { DEFAULT_CONFIRMATION_TEMPLATE, DEFAULT_RESCHEDULE_TEMPLATE, DEFAULT_CANCEL_TEMPLATE } = await import(
      "@/lib/booking-confirmation"
    );
    expect(DEFAULT_CONFIRMATION_TEMPLATE).toContain("Agregar a mi calendario: {calendario}");
    expect(DEFAULT_RESCHEDULE_TEMPLATE).toContain("Actualizar mi calendario: {calendario}");
    expect(DEFAULT_CANCEL_TEMPLATE).toContain("Quitar de mi calendario: {calendario}");
  });

  it("si la cita no tiene enlace de calendario, esa línea no se manda", async () => {
    const { renderConfirmation, DEFAULT_CONFIRMATION_TEMPLATE } = await import("@/lib/booking-confirmation");
    const sin = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { nombre: "Ana", fecha: "Miércoles 21", hora: "9:30 a.m." });
    expect(sin).not.toContain("calendario");
    const con = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { nombre: "Ana", calendario: "https://x.test/c.ics" });
    expect(con).toContain("📅 Agregar a mi calendario: https://x.test/c.ics");
  });

  it("el asistente arma la línea según el mensaje: agregar, actualizar o quitar", async () => {
    const { buildConfirmationTemplate, defaultWizardState } = await import("@/lib/booking-confirmation");
    expect(buildConfirmationTemplate(defaultWizardState("confirmation"), "confirmation")).toContain("Agregar a mi calendario: {calendario}");
    expect(buildConfirmationTemplate(defaultWizardState("reschedule"), "reschedule")).toContain("Actualizar mi calendario: {calendario}");
    expect(buildConfirmationTemplate(defaultWizardState("cancel"), "cancel")).toContain("Quitar de mi calendario: {calendario}");
  });
});
