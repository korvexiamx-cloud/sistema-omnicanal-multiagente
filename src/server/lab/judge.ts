import { z } from "zod";
import { chatJson } from "@/lib/ai";
import { buildJudgePrompt } from "@/server/ai/prompts";

/** Veredicto estructurado del juez (FR-032, contrato ai.md). */
const Verdict = z.object({
  veredicto: z.enum(["verde", "amarillo", "rojo"]),
  hallazgos: z.array(
    z.object({
      tipo: z.enum(["alucinacion", "fuera_de_kb", "debio_escalar", "tono"]),
      evidencia: z.string(),
      sugerencia: z
        .object({ pregunta: z.string(), respuesta: z.string() })
        .optional(),
      /** Regla corta para el prompt del agente (tono / debió escalar). */
      regla: z.string().optional(),
    })
  ),
});

export type VerdictType = z.infer<typeof Verdict>;

type TranscriptLine = { role: "cliente" | "agente"; text: string };

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Valida el veredicto del juez con código, para que el score no dependa de
 * hallazgos inventados o mal citados (el juez a veces «cita» una línea del
 * CLIENTE como falla del agente, o marca amarillo sin nada concreto):
 * - Un hallazgo debe citar texto que SÍ está en una línea del AGENTE
 *   (`debio_escalar` también puede citar la del cliente que pidió el humano).
 * - Si el agente SÍ ejecutó el escalado (handoff), `debio_escalar` no aplica:
 *   el transcript solo muestra texto y el juez no ve la acción.
 * - Sin hallazgos válidos el veredicto es verde, diga lo que diga el juez.
 */
export function sanitizeVerdict(
  verdict: VerdictType,
  transcript: TranscriptLine[],
  opts: { handoffExecuted?: boolean } = {}
): VerdictType {
  const agentText = normalize(
    transcript.filter((t) => t.role === "agente").map((t) => t.text).join(" ")
  );
  const allText = normalize(transcript.map((t) => t.text).join(" "));
  const hallazgos = verdict.hallazgos.filter((h) => {
    const ev = normalize(h.evidencia.replace(/^\s*(agente|cliente)\s*:\s*/i, ""));
    if (!ev) return false;
    const found = (haystack: string) => haystack.includes(ev) || haystack.includes(ev.slice(0, 40));
    if (h.tipo === "debio_escalar") {
      if (opts.handoffExecuted) return false;
      return found(allText);
    }
    return found(agentText);
  });
  if (hallazgos.length === 0) return { veredicto: "verde", hallazgos: [] };
  return { veredicto: verdict.veredicto, hallazgos };
}

type JudgeOutcome =
  | { status: "done"; verdict: VerdictType }
  | { status: "judge_failed"; detail: string };

/**
 * UNA llamada del juez por conversación. Los reintentos viven dentro de
 * chatJson; si aun así la salida es inválida, el caso queda judge_failed —
 * visible en el reporte y excluido del score. La corrida continúa.
 */
export async function judgeCase(input: {
  organizationId: string;
  personaKey: string;
  transcript: { role: "cliente" | "agente"; text: string }[];
  kbText: string;
  behaviorText: string;
  /** El agente ejecutó un handoff real durante la conversación (el transcript no lo muestra). */
  handoffExecuted?: boolean;
}): Promise<JudgeOutcome> {
  const { system, user } = buildJudgePrompt({
    persona: input.personaKey,
    transcript: input.transcript,
    kbText: input.kbText,
    behaviorText: input.behaviorText,
    signals: input.handoffExecuted
      ? [
          "El agente EJECUTÓ el escalado a una persona (handoff): la conversación quedó pasada a un humano. No marques debio_escalar.",
        ]
      : [],
  });
  const result = await chatJson(
    Verdict,
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { organizationId: input.organizationId, judge: true }
  );
  if (!result.ok) {
    // Diagnóstico operativo: el caso queda visible como judge_failed y aquí
    // queda el porqué (incluye el raw= truncado del proveedor).
    console.error(
      `[lab] juez falló para ${input.personaKey}: ${result.error} — ${result.detail}`
    );
    return { status: "judge_failed", detail: result.detail };
  }
  return {
    status: "done",
    verdict: sanitizeVerdict(result.data, input.transcript, {
      handoffExecuted: input.handoffExecuted,
    }),
  };
}

/**
 * Score 0-100: % ponderado de conversaciones verdes (FR-033).
 * verde = 1 · amarillo = 0.5 · rojo = 0. judge_failed fuera del denominador.
 */
export function computeScore(
  cases: { status: string; veredicto: string | null }[]
): number | null {
  const judged = cases.filter(
    (c) => c.status === "done" && c.veredicto !== null
  );
  if (judged.length === 0) return null;
  const points = judged.reduce((acc, c) => {
    if (c.veredicto === "verde") return acc + 1;
    if (c.veredicto === "amarillo") return acc + 0.5;
    return acc;
  }, 0);
  return Math.round((100 * points) / judged.length);
}
