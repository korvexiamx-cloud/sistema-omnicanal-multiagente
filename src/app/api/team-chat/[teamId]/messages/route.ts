import { z } from "zod";
import { apiError, parseBody, withPage } from "@/lib/api";
import { CHAT_MAX_FILES, TEAM_CHAT_MAX_LEN } from "@/lib/team-chat";
import { ChatFileError, processAttachments } from "@/server/team-chat/files";
import { cleanRefs, invalidRefs } from "@/server/team-chat/refs";
import { getAccess } from "@/server/roles/service";
import { isTeamMember, listMessages, postMessage } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ teamId: string }> };

/** 404 y no 403: no se revela si un equipo ajeno existe. */
const notMember = () => apiError(404, "not_found", "Equipo no encontrado");

export const GET = withPage("team-chat", async (session, req: Request, ctx: Ctx) => {
  const { teamId } = await ctx.params;
  if (!(await isTeamMember(session.organizationId, session.userId, teamId))) return notMember();
  const url = new URL(req.url);
  const beforeRaw = url.searchParams.get("before");
  const before = beforeRaw ? new Date(beforeRaw) : undefined;
  const limit = Number(url.searchParams.get("limit")) || 50;
  const messages = await listMessages(
    session.organizationId,
    teamId,
    { before: before && !Number.isNaN(before.getTime()) ? before : undefined, limit },
    await getAccess(session)
  );
  // Si llegó una página completa puede haber más atrás (historial paginado).
  return Response.json({ messages, hasMore: messages.length >= Math.min(Math.max(limit, 1), 100) });
});

const postSchema = z.object({
  body: z.string().max(TEAM_CHAT_MAX_LEN * 2).default(""),
  refs: z.array(z.object({ type: z.string(), id: z.string() })).max(20).optional(),
});

/**
 * Mensaje de texto (JSON) o con archivos (multipart: `body`, `refs` en JSON y
 * `files`). Las referencias deben existir en este negocio y el que escribe debe
 * poder verlas; los archivos se validan y se reducen antes de guardar nada.
 */
export const POST = withPage("team-chat", async (session, req: Request, ctx: Ctx) => {
  const { teamId } = await ctx.params;
  if (!(await isTeamMember(session.organizationId, session.userId, teamId))) return notMember();

  let bodyText = "";
  let rawRefs: unknown = [];
  let incoming: { name: string; type: string; bytes: Buffer }[] = [];

  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return apiError(400, "invalid_body", "No se pudo leer el mensaje");
    bodyText = String(form.get("body") ?? "");
    try {
      rawRefs = JSON.parse(String(form.get("refs") ?? "[]"));
    } catch {
      return apiError(422, "invalid_body", "Referencias inválidas");
    }
    const files = form.getAll("files").filter((f): f is File => typeof f !== "string");
    if (files.length > CHAT_MAX_FILES) return apiError(422, "too_many_files", `Máximo ${CHAT_MAX_FILES} archivos por mensaje.`);
    incoming = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) })));
  } else {
    const body = await parseBody(req, postSchema);
    if (!body.ok) return body.response;
    bodyText = body.data.body ?? "";
    rawRefs = body.data.refs ?? [];
  }

  const access = await getAccess(session);
  const refs = cleanRefs(rawRefs);
  if (refs.length > 0 && (await invalidRefs(session.organizationId, access, refs)).length > 0) {
    return apiError(422, "invalid_ref", "Alguna referencia no existe o tu rol no puede verla.");
  }
  let files;
  try {
    files = await processAttachments(incoming);
  } catch (err) {
    if (err instanceof ChatFileError) return apiError(err.status, "invalid_file", err.message);
    throw err;
  }
  const message = await postMessage({
    organizationId: session.organizationId,
    userId: session.userId,
    teamId,
    body: bodyText,
    refs,
    files,
    access,
  });
  if (!message) return apiError(400, "empty", "Escribe un mensaje");
  return Response.json({ message }, { status: 201 });
});
