import { describe, expect, it } from "vitest";
import { adWindowLeft } from "@/components/inbox/ad-window-badge";

const now = new Date("2026-10-08T12:00:00Z");

describe("adWindowLeft", () => {
  it("horas restantes mientras la ventana de 72 h siga abierta", () => {
    expect(adWindowLeft("2026-10-10T12:00:00Z", now)).toBe("48 h");
    expect(adWindowLeft("2026-10-08T14:30:00Z", now)).toBe("2 h");
  });

  it("minutos cuando falta menos de una hora", () => {
    expect(adWindowLeft("2026-10-08T12:45:00Z", now)).toBe("45 min");
  });

  it("nada si ya cerró, no hay ventana o la fecha no es válida", () => {
    expect(adWindowLeft("2026-10-08T11:59:00Z", now)).toBeNull();
    expect(adWindowLeft(null, now)).toBeNull();
    expect(adWindowLeft("nunca", now)).toBeNull();
  });
});
