import { describe, expect, it } from "vitest";
import { validateMapUrl, featuresSchema } from "@/lib/map-links";
import { renderLocations } from "@/server/ai/prompts";

describe("enlaces de mapas", () => {
  it("acepta Google Maps y Mapas de Apple", () => {
    expect(validateMapUrl("https://maps.app.goo.gl/abc123", "google").ok).toBe(true);
    expect(validateMapUrl("https://www.google.com/maps/place/Sala+Central", "google").ok).toBe(true);
    expect(validateMapUrl("https://maps.google.com/?q=32.6,-115.4", "google").ok).toBe(true);
    expect(validateMapUrl("https://maps.apple.com/?address=Calle%201", "apple").ok).toBe(true);
  });

  it("rechaza http, otros dominios y mezclar tipos", () => {
    expect(validateMapUrl("http://maps.app.goo.gl/abc", "google").ok).toBe(false);
    expect(validateMapUrl("https://evil.com/maps", "google").ok).toBe(false);
    expect(validateMapUrl("https://www.google.com/search?q=x", "google").ok).toBe(false);
    expect(validateMapUrl("https://maps.apple.com/?q=x", "google").ok).toBe(false);
    expect(validateMapUrl("https://maps.app.goo.gl/abc", "apple").ok).toBe(false);
    expect(validateMapUrl("no es un enlace", "google").ok).toBe(false);
  });

  it("limita las características", () => {
    expect(featuresSchema.safeParse(["Pasto sintético", "Iluminación LED"]).success).toBe(true);
    expect(featuresSchema.safeParse(Array.from({ length: 21 }, (_, i) => `c${i}`)).success).toBe(false);
    expect(featuresSchema.safeParse([""]).success).toBe(false);
  });
});

describe("renderLocations (lo que lee el agente)", () => {
  it("lista solo los datos que existen, con los enlaces tal cual", () => {
    const text = renderLocations([
      {
        name: "Salón 1",
        address: "Blvd. Ejemplo 123",
        description: "Salón con iluminación y estacionamiento",
        features: ["Iluminación LED", "Vestidores"],
        capacity: 10,
        pricing: "$600 por hora",
        googleMaps: "https://maps.app.goo.gl/abc",
        appleMaps: null,
        media: 3,
      },
      { name: "Consultorio", address: null, description: null, features: [], capacity: null, pricing: null, googleMaps: null, appleMaps: null, media: 0 },
    ]);
    expect(text).toContain("- Salón 1 — Dirección: Blvd. Ejemplo 123 | Descripción: Salón con iluminación y estacionamiento | Características: Iluminación LED, Vestidores | Capacidad: 10 personas | Tarifas/condiciones: $600 por hora | Google Maps: https://maps.app.goo.gl/abc");
    expect(text).not.toContain("Mapas de Apple");
    expect(text).toContain("- Consultorio");
    expect(text.split("\n")).toHaveLength(2);
  });
});
