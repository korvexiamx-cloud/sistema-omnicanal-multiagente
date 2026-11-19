import { describe, expect, it } from "vitest";
import { mapsLinkFor, renderLocationText } from "@/lib/location-share";

const base = { name: "Sucursal Centro", address: "Calle 5 #100, Ciudad A", googleMapsUrl: null, appleMapsUrl: null };

describe("texto para compartir un lugar", () => {
  it("usa el enlace de Google Maps guardado", () => {
    const t = renderLocationText({ ...base, googleMapsUrl: "https://maps.app.goo.gl/abc" });
    expect(t).toBe("📍 Sucursal Centro\nCalle 5 #100, Ciudad A\nhttps://maps.app.goo.gl/abc");
  });

  it("sin enlace arma uno con la dirección", () => {
    const link = mapsLinkFor(base)!;
    expect(link).toContain("google.com/maps/search");
    expect(decodeURIComponent(link)).toContain("Calle 5 #100");
  });

  it("sin enlace ni dirección solo sale el nombre", () => {
    expect(renderLocationText({ ...base, address: null })).toBe("📍 Sucursal Centro");
  });

  it("agrega Apple Maps si está dado de alta", () => {
    expect(renderLocationText({ ...base, appleMapsUrl: "https://maps.apple.com/?q=x" })).toContain("Apple Maps: https://maps.apple.com/?q=x");
  });
});
