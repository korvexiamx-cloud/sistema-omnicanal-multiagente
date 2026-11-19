import { z } from "zod";
import { parseBody, withCapability } from "@/lib/api";
import {
  AI_REPLY_PROMPT_MAX_LENGTH,
  AUTO_DM_KEYWORDS_MAX_LENGTH,
  AUTO_DM_MAX_LENGTH,
  PUBLIC_REPLY_TEXT_MAX_LENGTH,
} from "@/lib/comments";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";
import { getCommentSettings, saveCommentSettings, toSettingsDto } from "@/server/comments/settings";

export const dynamic = "force-dynamic";

/** Ajustes del mensaje privado automático al comentar. Solo propietario y administradores. */
export const GET = withCapability("channels", async (session) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  return Response.json({ settings: toSettingsDto(await getCommentSettings(session.organizationId)) });
});

const putSchema = z.object({
  autoDmEnabled: z.boolean().optional(),
  autoDmFacebook: z.boolean().optional(),
  autoDmInstagram: z.boolean().optional(),
  autoDmText: z.string().max(AUTO_DM_MAX_LENGTH).nullable().optional(),
  aiReplyEnabled: z.boolean().optional(),
  publicReplyMode: z.enum(["off", "ia", "fijo"]).optional(),
  publicReplyText: z.string().max(PUBLIC_REPLY_TEXT_MAX_LENGTH).nullable().optional(),
  autoDmMode: z.enum(["fijo", "ia"]).optional(),
  aiReplyPrompt: z.string().max(AI_REPLY_PROMPT_MAX_LENGTH).nullable().optional(),
  autoDmKeywords: z.string().max(AUTO_DM_KEYWORDS_MAX_LENGTH).nullable().optional(),
  reactionMessageMode: z.enum(["off", "gracias", "todo"]).optional(),
  reactionCommentMode: z.enum(["off", "positivos", "todos"]).optional(),
});

export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const d = body.data;
  await saveCommentSettings(session.organizationId, {
    ...(d.autoDmEnabled !== undefined && { autoDmEnabled: d.autoDmEnabled }),
    ...(d.aiReplyEnabled !== undefined && { aiReplyEnabled: d.aiReplyEnabled }),
    ...(d.publicReplyMode !== undefined && { publicReplyMode: d.publicReplyMode }),
    ...(d.publicReplyText !== undefined && { publicReplyText: d.publicReplyText?.trim() || null }),
    ...(d.autoDmMode !== undefined && { autoDmMode: d.autoDmMode }),
    ...(d.aiReplyPrompt !== undefined && { aiReplyPrompt: d.aiReplyPrompt?.trim() || null }),
    ...(d.autoDmFacebook !== undefined && { autoDmFacebook: d.autoDmFacebook }),
    ...(d.autoDmInstagram !== undefined && { autoDmInstagram: d.autoDmInstagram }),
    ...(d.autoDmText !== undefined && { autoDmText: d.autoDmText?.trim() || null }),
    ...(d.autoDmKeywords !== undefined && { autoDmKeywords: d.autoDmKeywords?.trim() || null }),
    ...(d.reactionMessageMode !== undefined && { reactionMessageMode: d.reactionMessageMode }),
    ...(d.reactionCommentMode !== undefined && { reactionCommentMode: d.reactionCommentMode }),
  });
  return Response.json({ ok: true });
});
