import { z } from "zod";
import { parseBody, withCapability } from "@/lib/api";
import {
  AI_REPLY_PROMPT_MAX_LENGTH,
  AUTO_DM_KEYWORDS_MAX_LENGTH,
  AUTO_DM_MAX_LENGTH,
  PUBLIC_REPLY_TEXT_MAX_LENGTH,
} from "@/lib/comments";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";
import { deletePostRule, listPostsWithRules, savePostRule } from "@/server/comments/post-rules";

export const dynamic = "force-dynamic";

/** Publicaciones configurables, cada una con su regla (o null = se usa lo general). Solo propietario y administradores. */
export const GET = withCapability("channels", async (session) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  return Response.json({ posts: await listPostsWithRules(session.organizationId) });
});

const channel = z.enum(["facebook", "instagram"]);
const postId = z.string().trim().min(1).max(200);

const putSchema = z.object({
  channel,
  postId,
  publicReplyMode: z.enum(["off", "ia", "fijo"]).nullable().optional(),
  publicReplyText: z.string().max(PUBLIC_REPLY_TEXT_MAX_LENGTH).nullable().optional(),
  aiReplyPrompt: z.string().max(AI_REPLY_PROMPT_MAX_LENGTH).nullable().optional(),
  autoDmMode: z.enum(["off", "fijo", "ia"]).nullable().optional(),
  autoDmText: z.string().max(AUTO_DM_MAX_LENGTH).nullable().optional(),
  keywords: z.string().max(AUTO_DM_KEYWORDS_MAX_LENGTH).nullable().optional(),
});

/** Guarda la regla de UNA publicación (todo en «igual que lo general» la borra). */
export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const { channel: ch, postId: id, ...rule } = body.data;
  const saved = await savePostRule(session.organizationId, ch, id, rule);
  return Response.json({ rule: saved });
});

const deleteSchema = z.object({ channel, postId });

export const DELETE = withCapability("channels", async (session, req: Request) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const body = await parseBody(req, deleteSchema);
  if (!body.ok) return body.response;
  await deletePostRule(session.organizationId, body.data.channel, body.data.postId);
  return Response.json({ ok: true });
});
