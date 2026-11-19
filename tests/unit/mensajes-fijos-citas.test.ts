import { describe, expect, it } from "vitest";
import {
  APPOINTMENT_FIXED_MESSAGES,
  FIXED_MESSAGES,
  NON_APPOINTMENT_FIXED_MESSAGES,
  mergeFixedGroup,
} from "@/lib/fixed-messages";

describe("mensajes fijos del sistema ligados a citas", () => {
  const ids = FIXED_MESSAGES.map((m) => m.id);

  it("son ids reales y nunca incluyen la despedida ni el link de pago", () => {
    for (const id of APPOINTMENT_FIXED_MESSAGES) expect(ids).toContain(id);
    expect(APPOINTMENT_FIXED_MESSAGES).not.toContain("farewell");
    expect(APPOINTMENT_FIXED_MESSAGES).not.toContain("payment_link_intro");
  });

  it("los de cita son todos los de cita que se veían en Mensajes fijos", () => {
    const visibleCita = FIXED_MESSAGES.filter(
      (m) => m.id !== "farewell" && m.id !== "payment_link_intro"
    ).map((m) => m.id);
    expect([...APPOINTMENT_FIXED_MESSAGES].sort()).toEqual(visibleCita.sort());
  });

  it("los dos grupos no se cruzan y juntos son todos los mensajes", () => {
    for (const id of NON_APPOINTMENT_FIXED_MESSAGES) expect(APPOINTMENT_FIXED_MESSAGES).not.toContain(id);
    expect([...NON_APPOINTMENT_FIXED_MESSAGES, ...APPOINTMENT_FIXED_MESSAGES].sort()).toEqual([...ids].sort());
  });
});

describe("mergeFixedGroup", () => {
  it("cambia solo los ids del grupo y conserva los demás tal como estaban guardados", () => {
    const latest = { farewell: "Adiós 👋", cancel_confirm: "viejo" };
    const out = mergeFixedGroup(latest, { cancel_confirm: "Nuevo texto de confirmar", farewell: "pisado" }, APPOINTMENT_FIXED_MESSAGES);
    expect(out.farewell).toBe("Adiós 👋");
    expect(out.cancel_confirm).toBe("Nuevo texto de confirmar");
  });

  it("un id del grupo vacío o ausente se quita (vuelve al texto de siempre)", () => {
    const out = mergeFixedGroup({ cancel_kept: "x", reschedule_intro: "y", farewell: "z" }, { cancel_kept: "  " }, APPOINTMENT_FIXED_MESSAGES);
    expect(out).toEqual({ farewell: "z" });
  });

  it("sirve igual con adjuntos (lista vacía = sin adjuntos)", () => {
    const att = { cancel_kept: [{ kind: "link" }], payment_link_intro: [{ kind: "link" }] };
    const out = mergeFixedGroup(att, { cancel_kept: [] }, APPOINTMENT_FIXED_MESSAGES);
    expect(Object.keys(out)).toEqual(["payment_link_intro"]);
  });
});
