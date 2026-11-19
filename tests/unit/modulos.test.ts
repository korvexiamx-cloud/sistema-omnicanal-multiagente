import { describe, expect, it, vi } from "vitest";
import { runModuleHandlers } from "@/server/modules/runtime";
import { esEtapaDePrueba } from "@/modules/vehiculos";
import type { ModuleDef } from "@/modules/types";

const mod = (id: string, fn: () => Promise<void>): ModuleDef => ({
  id,
  label: id,
  description: id,
  on: { "lead.stage_changed": fn },
});

describe("runtime de módulos", () => {
  it("solo invoca los módulos activos de la cuenta", async () => {
    const a = vi.fn(async () => {});
    const b = vi.fn(async () => {});
    await runModuleHandlers([mod("a", a), mod("b", b)], ["a"], "org1", "lead.stage_changed", {});
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });

  it("sin módulos activos no ejecuta nada", async () => {
    const a = vi.fn(async () => {});
    await runModuleHandlers([mod("a", a)], [], "org1", "lead.stage_changed", {});
    expect(a).not.toHaveBeenCalled();
  });

  it("el fallo de un módulo no tumba a los demás", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ok = vi.fn(async () => {});
    await runModuleHandlers(
      [
        mod("malo", async () => {
          throw new Error("x");
        }),
        mod("bueno", ok),
      ],
      ["malo", "bueno"],
      "org1",
      "lead.stage_changed",
      {}
    );
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("no entrega eventos a los que el módulo no se suscribió", async () => {
    const a = vi.fn(async () => {});
    await runModuleHandlers([mod("a", a)], ["a"], "org1", "booking.created", {});
    expect(a).not.toHaveBeenCalled();
  });
});

describe("módulo vehiculos", () => {
  it("reconoce la etapa de prueba de manejo", () => {
    expect(esEtapaDePrueba("Prueba de manejo")).toBe(true);
    expect(esEtapaDePrueba("Test Drive agendado")).toBe(true);
    expect(esEtapaDePrueba("Cotización")).toBe(false);
    expect(esEtapaDePrueba(null)).toBe(false);
  });
});
