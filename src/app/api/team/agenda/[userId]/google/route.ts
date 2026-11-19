import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canEditProfessionalAgenda } from "@/server/agenda/access";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { gcalConfigured } from "@/server/agenda/gcal/config";
import { beginConnect, safeBack } from "@/server/agenda/gcal/connect";
import { deleteLink, getLinkForProfessional, toPublic } from "@/server/agenda/gcal/links";
import { ensureMemberProfiles, listProfessionals } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string }> };

async function resolvePro(orgId: string, userId: string) {
  await ensureMemberProfiles(orgId);
  return (await listProfessionals(orgId)).find((p) => p.userId === userId) ?? null;
}

/** Estado de la conexión con Google Calendar de esta persona. Nunca devuelve el token. */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { userId } = await ctx.params;
  const pro = await resolvePro(session.organizationId, userId);
  if (!pro) return apiError(404, "not_found", "Miembro no encontrado");
  const link = await getLinkForProfessional(session.organizationId, pro.id);
  return Response.json({
    configured: gcalConfigured(),
    canEdit: await canEditProfessionalAgenda(session, pro.id),
    link: link ? toPublic(link) : null,
  });
});

const postSchema = z.object({ back: z.string().max(300).optional() });

/** Empieza la conexión: devuelve la URL del consentimiento de Google. */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!gcalConfigured()) return apiError(404, "not_configured", "Google Calendar no está configurado en esta instancia");
  const { userId } = await ctx.params;
  const pro = await resolvePro(session.organizationId, userId);
  if (!pro) return apiError(404, "not_found", "Miembro no encontrado");
  if (!(await canEditProfessionalAgenda(session, pro.id))) {
    return apiError(403, "forbidden", "Solo puedes conectar tu propio calendario.");
  }
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const url = await beginConnect({ kind: "pro", id: pro.id, back: safeBack(body.data.back) });
  return Response.json({ url });
});

export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { userId } = await ctx.params;
  const pro = await resolvePro(session.organizationId, userId);
  if (!pro) return apiError(404, "not_found", "Miembro no encontrado");
  if (!(await canEditProfessionalAgenda(session, pro.id))) {
    return apiError(403, "forbidden", "Solo puedes desconectar tu propio calendario.");
  }
  const link = await getLinkForProfessional(session.organizationId, pro.id);
  if (link) await deleteLink(link);
  return Response.json({ ok: true });
});
