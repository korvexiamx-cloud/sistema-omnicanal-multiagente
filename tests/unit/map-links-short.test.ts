import { describe, expect, it } from "vitest";
import { shortMapUrl } from "@/lib/map-links";
import { renderConfirmation, DEFAULT_CONFIRMATION_TEMPLATE } from "@/lib/booking-confirmation";

describe("shortMapUrl", () => {
  it("deja solo el place-id en Apple Maps", () => {
    const long =
      "https://maps.apple.com/place?place-id=I72386A5AAD81FC03&address=Bulevar+General&coordinate=32.6%2C-115.4&name=Dent%C3%A1lite&_provider=9902";
    expect(shortMapUrl(long)).toBe("https://maps.apple.com/place?place-id=I72386A5AAD81FC03");
  });

  it("no toca Google Maps ni enlaces sin place-id", () => {
    expect(shortMapUrl("https://maps.app.goo.gl/XnaRcfgQNzy1Z2cZ7")).toBe("https://maps.app.goo.gl/XnaRcfgQNzy1Z2cZ7");
    expect(shortMapUrl("https://maps.apple.com/?q=Negocio Ejemplo")).toBe("https://maps.apple.com/?q=Negocio Ejemplo");
    expect(shortMapUrl(null)).toBeNull();
  });
});

describe("confirmación con duración", () => {
  it("muestra la duración y la omite si no hay", () => {
    const con = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { nombre: "Mario", duracion: "2 h" });
    expect(con).toContain("Duración: 2 h");
    const sin = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { nombre: "Mario" });
    expect(sin).not.toContain("Duración");
  });
});
