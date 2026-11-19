import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth, withManager } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { logAudit } from "@/server/audit/log";
import { publish } from "@/server/events/bus";
import { sendProfessionalCard } from "@/server/team/card";
import { getAccess } from "@/server/roles/service";
import { getViewer } from "@/server/inbox/access";
import { markConversationSeen } from "@/server/inbox/typing";
import {
  getLastHumanReplies,
  getNextBookingAt,
  serializeConversation,
  getConversation,
  updateConversation,
} from "@/server/inbox/queries";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  aiEnabled: z.boolean().optional(),
  followupsPaused: z.boolean().optional(),
  reactivate: z.boolean().optional(),
  markRead: z.boolean().optional(),
  assignedUserId: z.string().min(1).nullable().optional(),
  assignedTeamId: z.string().min(1).nullable().optional(),
});

type Params = { params: Promise<{ id: string }> };

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const viewer = await getViewer(session);
  if (!(await getConversation(session.organizationId, id, viewer))) {
    return apiError(404, "not_found", "Conversación no encontrada");
  }
  // Cambiar quién atiende o si responde la IA exige poder tomar/devolver conversaciones;
  // marcar como leída (lo único que hace un rol de solo consulta) no.
  const touchesHandling =
    body.data.aiEnabled !== undefined ||
    body.data.reactivate !== undefined ||
    body.data.followupsPaused !== undefined ||
    body.data.assignedUserId !== undefined ||
    body.data.assignedTeamId !== undefined;
  if (touchesHandling && !(await getAccess(session)).capabilities.has("handoffs")) {
    return apiError(403, "forbidden", "Tu rol no puede tomar ni devolver conversaciones");
  }
  // Reasignar es de quien administra; un agente solo puede tomarla para sí.
  if (
    viewer.restricted &&
    ((body.data.assignedUserId !== undefined && body.data.assignedUserId !== session.userId && body.data.assignedUserId !== null) ||
      body.data.assignedTeamId !== undefined)
  ) {
    return apiError(403, "forbidden", "Solo un administrador puede reasignar a otras personas");
  }
  const db = getDb();
  if (body.data.assignedUserId) {
    const m = await db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(
        scoped(
          schema.member.organizationId,
          session.organizationId,
          eq(schema.member.userId, body.data.assignedUserId)
        )
      )
      .limit(1);
    if (!m[0]) return apiError(422, "invalid", "Ese agente no pertenece a la organización");
  }
  if (body.data.assignedTeamId) {
    const t = await db
      .select({ id: schema.team.id })
      .from(schema.team)
      .where(
        scoped(
          schema.team.organizationId,
          session.organizationId,
          eq(schema.team.id, body.data.assignedTeamId),
          eq(schema.team.kind, "group")
        )
      )
      .limit(1);
    if (!t[0]) return apiError(422, "invalid", "Ese equipo no existe");
  }

  const updated = await updateConversation(session.organizationId, id, body.data);
  if (!updated) return apiError(404, "not_found", "Conversación no encontrada");

  // Una persona abrió el chat: «visto» también del lado de Facebook/Instagram (best-effort, sin frenar).
  if (body.data.markRead) void markConversationSeen(session.organizationId, id);

  // Una persona toma el chat: su tarjeta (si el negocio la activó), sin frenar la respuesta.
  if (body.data.assignedUserId) {
    void sendProfessionalCard({
      organizationId: session.organizationId,
      conversationId: id,
      userId: body.data.assignedUserId,
      trigger: "handoff",
    });
  }

  // Bitácora: quién apagó/encendió la IA de un chat o se lo asignó (el contacto da el nombre del cliente).
  if (body.data.aiEnabled !== undefined) {
    await logAudit({
      organizationId: session.organizationId,
      actor: { userId: session.userId },
      action: "conversation.ai_toggled",
      entityType: "contact",
      entityId: updated.contactId,
      metadata: { enabled: body.data.aiEnabled },
    });
  }
  if (body.data.assignedUserId !== undefined) {
    const assignee = body.data.assignedUserId
      ? (
          await db
            .select({ name: schema.user.name })
            .from(schema.user)
            .where(eq(schema.user.id, body.data.assignedUserId))
            .limit(1)
        )[0]?.name
      : null;
    await logAudit({
      organizationId: session.organizationId,
      actor: { userId: session.userId },
      action: "conversation.assigned",
      entityType: "contact",
      entityId: updated.contactId,
      metadata: { assignedTo: assignee ?? "Nadie (sin asignar)" },
    });
  }

  const row = await getConversation(session.organizationId, id, viewer);
  if (row) {
    const replies = await getLastHumanReplies([id]);
    const dto = serializeConversation(
      row.conversation,
      row.contact,
      null,
      null,
      [],
      null,
      replies.get(id) ?? null,
      await getNextBookingAt(session.organizationId, row.contact.id)
    );
    publish(session.organizationId, {
      type: "conversation.updated",
      data: { conversation: dto },
    });
    return Response.json({ conversation: dto });
  }
  return Response.json({ conversation: null });
});

/**
 * Borra la conversación y sus mensajes (cascada). El contacto y su lead se
 * quedan: si vuelve a escribir, se abre una conversación nueva.
 */
export const DELETE = withManager(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
  const deleted = await db
    .delete(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        session.organizationId,
        eq(schema.conversation.id, id)
      )
    )
    .returning({ id: schema.conversation.id });
  if (!deleted[0]) return apiError(404, "not_found", "Conversación no encontrada");
  return Response.json({ deleted: true });
});
