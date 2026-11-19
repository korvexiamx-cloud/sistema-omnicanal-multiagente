import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { updateProfessional } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  telegramId: z.string().max(80).nullable().optional(),
  messengerId: z.string().max(80).nullable().optional(),
  instagramId: z.string().max(80).nullable().optional(),
  phone: z.string().max(30).nullable().optional(),
  staffPrompt: z.string().max(2000).nullable().optional(),
});

/** Solo los datos del modo staff; el resto del perfil se edita en Ajustes → Equipo / Agenda. */
export const PATCH = withCapability("agent_catalog", 
  async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
    const { id } = await ctx.params;
    const body = await parseBody(req, patchSchema);
    if (!body.ok) return body.response;
    const updated = await updateProfessional(session.organizationId, id, body.data);
    if (!updated) return apiError(404, "not_found", "Persona no encontrada");
    return Response.json({ ok: true });
  }
);
