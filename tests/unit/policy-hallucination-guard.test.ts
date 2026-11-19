import { describe, expect, it } from "vitest";
import { containsUngroundedPolicyClaim } from "@/server/ai/pipeline";

/**
 * El modelo inventaba plazos de cancelación/reembolso que no estaban en el
 * conocimiento del negocio ("hasta 1 semana antes de la fecha de salida"),
 * pese a que el prompt lo prohíbe explícitamente con ejemplo negativo. Esta
 * guardia detecta el patrón determinísticamente en vez de depender de que
 * el modelo obedezca una instrucción más.
 */
describe("containsUngroundedPolicyClaim", () => {
  it("detecta un plazo de cancelación inventado que no está en el KB", () => {
    const text =
      "Puedes cancelar o solicitar el reembolso de tu anticipo hasta 1 semana antes de la fecha de salida.";
    expect(containsUngroundedPolicyClaim(text, "(knowledge base vacío)")).toBe(true);
  });

  it("NO marca el plazo si SÍ está en el conocimiento del negocio", () => {
    const text = "Puedes cancelar hasta 1 semana antes de la fecha de salida.";
    const kb = "Política de cancelación: se puede cancelar hasta 1 semana antes de la fecha de salida.";
    expect(containsUngroundedPolicyClaim(text, kb)).toBe(false);
  });

  it("no marca texto que menciona un plazo sin hablar de cancelación/reembolso", () => {
    const text = "El vuelo sale 3 horas antes de lo previsto por el clima.";
    expect(containsUngroundedPolicyClaim(text, "(knowledge base vacío)")).toBe(false);
  });

  it("no marca texto sin ningún plazo numérico", () => {
    const text = "No tengo esa política a la mano, la confirmo con el equipo.";
    expect(containsUngroundedPolicyClaim(text, "(knowledge base vacío)")).toBe(false);
  });

  it("detecta el patrón 'dentro de las primeras N horas'", () => {
    const text = "Puedes solicitar reembolso dentro de las primeras 48 horas de tu compra.";
    expect(containsUngroundedPolicyClaim(text, "(knowledge base vacío)")).toBe(true);
  });
});
