import { describe, expect, it } from "vitest";
import { contactFirstName, fillNombre, fixedMessage } from "@/lib/fixed-messages";

describe("{nombre} en saludo y link de pago", () => {
  it("toma el nombre de pila y descarta nombres de respaldo", () => {
    expect(contactFirstName("Laura Pérez")).toBe("Laura");
    expect(contactFirstName("Contacto de Messenger")).toBe("");
    expect(contactFirstName("+52 686 123 4567")).toBe("");
    expect(contactFirstName(null)).toBe("");
  });

  it("rellena el saludo y, sin nombre, la frase queda limpia", () => {
    expect(fillNombre("¡Hola {nombre}! 😊 Soy Dani", "Laura Pérez")).toBe("¡Hola Laura! 😊 Soy Dani");
    expect(fillNombre("¡Hola {nombre}! 😊 Soy Dani", null)).toBe("¡Hola! 😊 Soy Dani");
    expect(fillNombre("Hola {nombre}, soy Dani", "Contacto de Instagram")).toBe("Hola, soy Dani");
    expect(fillNombre("Sin variable", "Laura")).toBe("Sin variable");
  });

  it("el link de pago acepta {nombre}", () => {
    const msgs = { payment_link_intro: "¡Listo {nombre}! Tu link de {monto} 🙌" };
    expect(fixedMessage(msgs, "payment_link_intro", { nombre: "Laura", monto: "$650" })).toBe("¡Listo Laura! Tu link de $650 🙌");
  });
});
