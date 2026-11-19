/**
 * Texto de «COMPORTAMIENTO CONFIGURADO» que ve el juez del Laboratorio.
 *
 * Debe reflejar lo MISMO que lee el agente real al armar su system prompt:
 * en modo prompt libre (`promptMode === "raw"`) es el `rawPrompt` completo
 * (los campos estructurados quedan vacíos u obsoletos y NO se usan), y en
 * ambos modos las instrucciones por etapa se suman al comportamiento base.
 * Sin esto el juez evalúa contra «(sin configurar)» y marca como falla
 * reglas que el prompt sí define (pagos, escalado, prohibiciones…).
 */

export type BehaviorProfile = {
  name: string;
  promptMode: "structured" | "raw";
  rawPrompt: string | null;
  tone: string | null;
  persona: string | null;
  objective: string | null;
  keyInfo: string | null;
  instructions: string | null;
  doNot: string | null;
  escalationRules: string | null;
  greeting: string | null;
};

type BehaviorStage = {
  name: string;
  kind: string;
  agentInstructions: string | null;
};

export function buildBehaviorText(
  profile: BehaviorProfile | undefined,
  stages: BehaviorStage[]
): string {
  if (!profile) return "";

  const raw = profile.promptMode === "raw" ? profile.rawPrompt?.trim() : "";
  const editorial = raw
    ? [`Nombre: ${profile.name}`, `PROMPT DEL AGENTE (texto completo):\n${raw}`]
    : [
        `Nombre: ${profile.name}`,
        profile.tone ? `Tono: ${profile.tone}` : null,
        profile.persona ? `Personificación: ${profile.persona}` : null,
        profile.objective ? `Objetivo: ${profile.objective}` : null,
        profile.keyInfo ? `Información clave: ${profile.keyInfo}` : null,
        profile.instructions ? `Instrucciones: ${profile.instructions}` : null,
        profile.doNot ? `No hacer: ${profile.doNot}` : null,
        profile.escalationRules ? `Escalado: ${profile.escalationRules}` : null,
        profile.greeting ? `Saludo: ${profile.greeting}` : null,
      ];

  const stageLines = stages
    .filter((s) => s.agentInstructions?.trim())
    .map((s) => `- ${s.name} (${s.kind}): ${s.agentInstructions!.trim()}`);

  return [
    ...editorial,
    stageLines.length > 0
      ? `INSTRUCCIONES POR ETAPA (se suman al comportamiento base mientras el lead está en esa etapa):\n${stageLines.join("\n")}`
      : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}
