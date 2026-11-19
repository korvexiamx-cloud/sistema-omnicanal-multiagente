import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getViewer } from "@/server/inbox/access";
import { getConversation } from "@/server/inbox/queries";
import { closeConsultation, getOpenConsultation, markAnswered } from "@/server/consultations/service";
import { scheduleOwnerAnswerTurn } from "@/server/ai/pipeline";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const answerSchema = z.object({ answer: z.string().trim().min(1).max(2000) });

/** La conversación existe y esta persona puede verla (misma regla que el resto de /api/conversations/[id]). */
async function canSee(organizationId: string, id: string, session: Parameters<typeof getViewer>[0]) {
  return Boolean(await getConversation(organizationId, id, await getViewer(session)));
}

/** «Ayúdame»: la consulta abierta del agente en esta conversación (o `null`). */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (!(await canSee(session.organizationId, id, session))) {
    return apiError(404, "not_found", "Conversación no encontrada");
  }
  const open = await getOpenConsultation(id);
  return Response.json({
    consultation: open
      ? { id: open.id, question: open.question, context: open.context, createdAt: open.createdAt.toISOString() }
      : null,
  });
});

/** El negocio contesta lo que el agente no sabía: se guarda y el agente se lo redacta al cliente. */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, answerSchema);
  if (!body.ok) return body.response;
  if (!(await canSee(session.organizationId, id, session))) {
    return apiError(404, "not_found", "Conversación no encontrada");
  }
  const open = await getOpenConsultation(id);
  if (!open || open.organizationId !== session.organizationId) {
    return apiError(409, "no_open_consultation", "Esta consulta ya fue respondida o cerrada");
  }
  // UPDATE condicional: si otra persona contestó a la vez, esta recibe 409 y no se duplica la respuesta al cliente.
  const done = await markAnswered(session.organizationId, open.id, session.userId, body.data.answer);
  if (!done) return apiError(409, "no_open_consultation", "Esta consulta ya fue respondida o cerrada");
  scheduleOwnerAnswerTurn(id, { question: open.question, answer: body.data.answer });
  return Response.json({ ok: true });
});

/** Cierra la consulta sin respuesta (p. ej. la persona atiende al cliente directamente). */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (!(await canSee(session.organizationId, id, session))) {
    return apiError(404, "not_found", "Conversación no encontrada");
  }
  const open = await getOpenConsultation(id);
  if (!open || open.organizationId !== session.organizationId) {
    return apiError(409, "no_open_consultation", "Esta consulta ya fue respondida o cerrada");
  }
  await closeConsultation(session.organizationId, open.id);
  return Response.json({ ok: true });
});
