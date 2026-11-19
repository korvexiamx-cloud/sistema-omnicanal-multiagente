import { describe, expect, it } from "vitest";
import { DEFAULT_TRIAL_CONFIG, cleanTrialConfig } from "@/lib/trial-config";

describe("configuración de la prueba", () => {
  it("por defecto: 7 días y nada de consumo gratis", () => {
    expect(DEFAULT_TRIAL_CONFIG).toEqual({ days: 7 });
    expect(cleanTrialConfig(undefined)).toEqual(DEFAULT_TRIAL_CONFIG);
    expect(cleanTrialConfig({})).toEqual(DEFAULT_TRIAL_CONFIG);
  });

  it("acepta días enteros de 1 a 90 y lo demás vuelve al valor por defecto", () => {
    expect(cleanTrialConfig({ days: 14 })).toEqual({ days: 14 });
    expect(cleanTrialConfig({ days: 0 }).days).toBe(7);
    expect(cleanTrialConfig({ days: 91 }).days).toBe(7);
    expect(cleanTrialConfig({ days: 3.5 }).days).toBe(7);
    expect(cleanTrialConfig({ days: "10" }).days).toBe(7);
  });

  it("un tope viejo guardado se ignora: la prueba no regala consumo", () => {
    expect(cleanTrialConfig({ days: 10, aiCapUsd: 5 })).toEqual({ days: 10 });
  });
});
