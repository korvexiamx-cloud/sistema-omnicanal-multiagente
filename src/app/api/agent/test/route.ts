import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { isAiConfiguredForOrg } from "@/lib/ai";
import { normalizeTestSlot } from "@/lib/test-slots";
import { selectedAgent } from "@/server/agents/selected";
import {
  getTestTranscript,
  resetTestConversation,
  sendTestMessage,
} from "@/server/ai/tester";

export const dynamic = "force-dynamic";

/** Historial de la conversación sandbox de "Probar el agente". */
export const GET = withPage("agent", async (session, req: Request) => {
  const slot = normalizeTestSlot(new URL(req.url).searchParams.get("slot"));
  const messages = await getTestTranscript(session.organizationId, slot);
  return Response.json({ messages });
});

const postSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  /** Probar como esta persona del equipo (modo staff) en vez de como cliente. */
  staffId: z.string().min(1).max(64).optional(),
  /** Probar como este cliente registrado (Modo clientes). */
  clientId: z.string().min(1).max(64).optional(),
  /** Cuál de los 10 clientes simulados escribe (1 a 10). */
  slot: z.number().int().min(1).max(10).optional(),
});

/** Manda un mensaje de prueba y corre un turno REAL del agente sobre él (sandbox). */
export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  if (!(await isAiConfiguredForOrg(session.organizationId))) {
    return apiError(
      409,
      "ai_not_configured",
      "Configura tu proveedor de IA para probar el agente"
    );
  }
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;

  // Con varios agentes se prueba el que se está editando.
  const agent = await selectedAgent(session.organizationId);
  const messages = await sendTestMessage(
    session.organizationId,
    body.data.text,
    body.data.staffId,
    agent?.id,
    body.data.clientId,
    body.data.slot
  );
  return Response.json({ messages });
});

/** Empieza una conversación de prueba nueva. */
export const DELETE = withCapability("agent_catalog", async (session, req: Request) => {
  const slot = normalizeTestSlot(new URL(req.url).searchParams.get("slot"));
  await resetTestConversation(session.organizationId, slot);
  return Response.json({ ok: true });
});
