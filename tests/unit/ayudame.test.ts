import { describe, expect, it } from "vitest";
import {
  DEFAULT_ASK_OWNER_TEXT,
  leaksConsultation,
  openConsultationNote,
  ownerAnswerNote,
} from "@/server/consultations/guard";
import { agentActionSchema, degradeAction, outgoingText } from "@/server/ai/actions";
import { buildAgentSystemPrompt } from "@/server/ai/prompts";

const opts = { agenda: false, pagos: false };

describe("Ayúdame — acción ask_owner", () => {
  const raw = { action: "ask_owner", question: "¿Hacen envíos a Tecate?", context: "Quiere 3 piezas", reply: "Déjame confirmarlo." };

  it("el esquema normal la acepta", () => {
    expect(agentActionSchema(opts).safeParse(raw).success).toBe(true);
  });

  it("con noAskOwner el esquema la rechaza (consulta abierta o turno de respuesta)", () => {
    expect(agentActionSchema({ ...opts, noAskOwner: true }).safeParse(raw).success).toBe(false);
    expect(agentActionSchema({ ...opts, noAskOwner: true }).safeParse({ action: "reply", text: "hola" }).success).toBe(true);
  });

  it("solo el reply sale al cliente, nunca la pregunta interna", () => {
    const a = agentActionSchema(opts).parse(raw);
    expect(outgoingText(a)).toBe("Déjame confirmarlo.");
    expect(degradeAction(a)).toEqual({ action: "reply", text: "Déjame confirmarlo." });
  });

  it("el prompt enseña la acción y la regla de no inventar", () => {
    const prompt = buildAgentSystemPrompt({
      profile: { businessName: "X" } as never,
      kb: [],
      stages: [{ name: "Nuevo" }],
    });
    expect(prompt).toContain('"action":"ask_owner"');
    expect(prompt).toContain("NO inventes: usa ask_owner");
  });
});

describe("Ayúdame — guardias", () => {
  it("detecta cuando el texto delata la consulta interna", () => {
    expect(leaksConsultation("Le pregunté al dueño y dice que sí")).toBe(true);
    expect(leaksConsultation("Ya consulté con mi jefe")).toBe(true);
    expect(leaksConsultation("Consultando con el gerente")).toBe(true);
  });

  it("no marca texto normal", () => {
    expect(leaksConsultation(DEFAULT_ASK_OWNER_TEXT)).toBe(false);
    expect(leaksConsultation("Ya lo confirmé: sí hacemos envíos a Tecate.")).toBe(false);
  });

  it("las notas internas llevan la pregunta y prohíben revelar la consulta", () => {
    expect(openConsultationNote("¿Envíos?")).toContain("¿Envíos?");
    const n = ownerAnswerNote("¿Envíos?", "Sí, $150");
    expect(n).toContain("Sí, $150");
    expect(n).toContain("NO copies el texto literal");
    expect(n).toContain("NUNCA menciones");
  });
});
