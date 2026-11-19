import { describe, expect, it } from "vitest";
import { PERSONAS, personasFor } from "@/server/lab/personas";

describe("personas del Laboratorio según si el negocio agenda", () => {
  it("con citas corren todas", () => {
    expect(personasFor(false)).toHaveLength(PERSONAS.length);
  });

  it("sin citas (bloqueadas o sin agenda) se omiten solo las que dependen de ellas", () => {
    const keys = personasFor(true).map((p) => p.key);
    expect(keys).not.toContain("quiere_agendar");
    expect(keys).not.toContain("cambia_cancela");
    expect(keys).toContain("comprador_decidido");
    expect(keys.length).toBe(PERSONAS.length - 2);
  });
});
