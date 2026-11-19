import { describe, expect, it } from "vitest";
import { behaviorPatch } from "@/lib/prompt-sections";

/**
 * Regresión: el autoguardado de Agente → Comportamiento mandaba el perfil ENTERO (el que cargó al abrir la pantalla)
 * y pisaba con esa copia vieja lo que otras tarjetas guardaron después: los mensajes fijos propios desaparecían y la
 * automatización volvía a su valor anterior. Ahora solo viaja el prompt.
 */
describe("behaviorPatch (autoguardado de Comportamiento)", () => {
  it("manda solo el modo y el prompt", () => {
    expect(behaviorPatch({ rawPrompt: "IDENTIDAD Y ROL\nEres Mía." })).toEqual({
      promptMode: "raw",
      rawPrompt: "IDENTIDAD Y ROL\nEres Mía.",
    });
  });

  it("no arrastra nada del resto del perfil, aunque se le pase un perfil completo", () => {
    const fullProfile = {
      rawPrompt: "texto",
      customMessages: [{ id: "cm_1", title: "Saludo", text: "Hola" }],
      fixedMessages: { farewell: "Adiós" },
      fixedAttachments: { farewell: [] },
      hiddenFixed: ["farewell"],
      inactivityDelayMinutes: 15,
      retargetingMessage: "viejo",
    };
    const patch = behaviorPatch(fullProfile);
    expect(Object.keys(patch).sort()).toEqual(["promptMode", "rawPrompt"]);
  });

  it("un prompt vacío o nulo se manda como texto vacío, nunca como undefined", () => {
    expect(behaviorPatch({ rawPrompt: null }).rawPrompt).toBe("");
    expect(behaviorPatch({}).rawPrompt).toBe("");
  });
});
