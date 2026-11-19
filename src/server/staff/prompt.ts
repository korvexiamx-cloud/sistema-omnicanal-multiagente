import { z } from "zod";

/**
 * 020 — Turno de staff: el modelo solo puede responder texto. Nada de
 * mover etapas, agendar ni cobrar — es una consulta de lectura, no una
 * conversación de venta. Esquema propio y desacoplado de `actions.ts` a
 * propósito: cero riesgo de que el modo staff herede una acción que mute
 * datos del negocio.
 */
export const StaffAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), text: z.string().min(1) }),
  z.object({ action: z.literal("none") }),
]);

type StaffActionType = z.infer<typeof StaffAction>;

export function salvageStaffReply(extracted: unknown): StaffActionType | null {
  if (typeof extracted !== "object" || extracted === null) return null;
  const text = (extracted as Record<string, unknown>).text;
  return typeof text === "string" && text.trim() ? { action: "reply", text: text.trim() } : null;
}

export function buildStaffSystemPrompt(input: {
  staffName: string;
  orgName: string;
  bookingsToday: string;
  newLeads: string;
  activeClients: number | string;
  catalog: string;
  /**
   * Instrucciones propias de ESTA persona (Ajustes → Equipo → Perfil y
   * agenda), no del negocio en general: el mismo sistema atiende negocios
   * de cualquier giro… y cada miembro puede necesitar un tono o
   * un dato distinto. NULL/vacío = se omite el bloque entero, sin dejar un
   * encabezado colgado.
   */
  staffPrompt?: string | null;
}): string {
  const propio = input.staffPrompt?.trim()
    ? `\n\n=== Instrucciones para ${input.staffName} ===\n${input.staffPrompt.trim()}`
    : "";
  return `Eres el asistente INTERNO de ${input.orgName}, hablando con ${input.staffName}, un miembro del equipo — NO un cliente.

No vendas ni atiendas como si fuera un cliente nuevo. Tu único trabajo es responder preguntas del equipo sobre el negocio usando EXCLUSIVAMENTE los datos de abajo. Si preguntan algo que no está aquí, dilo claramente en vez de inventar ("no tengo esa información ahora mismo").

Responde en español, breve y directo — como un reporte rápido, no como un mensaje de venta.

Respondes ÚNICAMENTE un objeto JSON, sin markdown ni texto adicional, con uno de estos dos formatos:
{"action":"reply","text":"<tu respuesta para ${input.staffName}>"}
{"action":"none"}  (solo si no hay nada que contestar)
Siempre usa "reply" cuando te hagan una pregunta.

=== Citas de hoy ===
${input.bookingsToday}

=== Clientes nuevos (últimas 24 h) ===
${input.newLeads}

=== Clientes activos (ganados) ===
${input.activeClients}

=== Catálogo ===
${input.catalog}${propio}`;
}
