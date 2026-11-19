import { cookies } from "next/headers";
import { getAgent, type AgentRow } from "@/server/agents/resolve";

/**
 * El agente que se está EDITANDO en Agente de IA (selector de la pantalla). Vive en una cookie del navegador para que las
 * pantallas y rutas que ya existían (perfil, canales, automatización…) sigan llamando igual y editen ese agente.
 * Es solo una preferencia de pantalla: se valida SIEMPRE contra la organización de la sesión (un id ajeno o borrado
 * cae al agente principal) y nunca decide quién atiende un chat.
 */
const SELECTED_AGENT_COOKIE = "kx_agent";

export async function selectedAgent(organizationId: string): Promise<AgentRow | undefined> {
  let id: string | null = null;
  try {
    id = (await cookies()).get(SELECTED_AGENT_COOKIE)?.value ?? null;
  } catch {
    id = null;
  }
  if (id) {
    const a = await getAgent(organizationId, { agentId: id });
    if (a) return a;
  }
  return getAgent(organizationId);
}
