import { scheduleAgentTurn } from "@/server/ai/pipeline";

/**
 * Punto de enganche del turno del agente tras la ingesta de un mensaje
 * entrante REAL (las conversaciones del Laboratorio invocan el pipeline
 * directamente, sin debounce). El gate de "¿hay proveedor de IA configurado
 * para esta organización?" vive en `runAgentTurn` — aquí no se conoce
 * todavía la organización dueña de la conversación.
 */
export async function maybeRunAgentTurn(
  conversationId: string
): Promise<void> {
  scheduleAgentTurn(conversationId);
}
