import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { DEFAULT_AUTO_DM_TEXT, DEFAULT_PUBLIC_REPLY_TEXT, type CommentSettingsDto } from "@/lib/comments";

type Row = typeof schema.commentSettings.$inferSelect;

const DEFAULTS = {
  autoDmEnabled: false,
  autoDmFacebook: true,
  autoDmInstagram: true,
  autoDmText: null,
  autoDmKeywords: null,
  aiReplyEnabled: false,
  aiReplyPrompt: null,
  publicReplyMode: "off",
  publicReplyText: null,
  autoDmMode: "fijo",
  reactionMessageMode: "off",
  reactionCommentMode: "off",
} as const;

export async function getCommentSettings(organizationId: string): Promise<Row | null> {
  const rows = await getDb()
    .select()
    .from(schema.commentSettings)
    .where(eq(schema.commentSettings.organizationId, organizationId))
    .limit(1);
  return rows[0] ?? null;
}

export function toSettingsDto(row: Row | null): CommentSettingsDto {
  return {
    autoDmEnabled: row?.autoDmEnabled ?? DEFAULTS.autoDmEnabled,
    autoDmFacebook: row?.autoDmFacebook ?? DEFAULTS.autoDmFacebook,
    autoDmInstagram: row?.autoDmInstagram ?? DEFAULTS.autoDmInstagram,
    autoDmText: row?.autoDmText ?? null,
    autoDmKeywords: row?.autoDmKeywords ?? null,
    aiReplyEnabled: (row?.publicReplyMode ?? DEFAULTS.publicReplyMode) === "ia",
    publicReplyMode: row?.publicReplyMode ?? DEFAULTS.publicReplyMode,
    publicReplyText: row?.publicReplyText ?? null,
    autoDmMode: row?.autoDmMode ?? DEFAULTS.autoDmMode,
    aiReplyPrompt: row?.aiReplyPrompt ?? DEFAULTS.aiReplyPrompt,
    reactionMessageMode: row?.reactionMessageMode ?? DEFAULTS.reactionMessageMode,
    reactionCommentMode: row?.reactionCommentMode ?? DEFAULTS.reactionCommentMode,
    defaultAutoDmText: DEFAULT_AUTO_DM_TEXT,
    defaultPublicReplyText: DEFAULT_PUBLIC_REPLY_TEXT,
  };
}

export async function saveCommentSettings(
  organizationId: string,
  patch: Partial<Omit<CommentSettingsDto, "defaultAutoDmText" | "defaultPublicReplyText">>
): Promise<void> {
  const db = getDb();
  // `aiReplyEnabled` (viejo) y `publicReplyMode` dicen lo mismo: se mantienen juntos.
  if (patch.publicReplyMode !== undefined) patch = { ...patch, aiReplyEnabled: patch.publicReplyMode === "ia" };
  else if (patch.aiReplyEnabled !== undefined) {
    patch = { ...patch, publicReplyMode: patch.aiReplyEnabled ? "ia" : "off" };
  }
  await db
    .insert(schema.commentSettings)
    .values({ id: newId("commentSettings"), organizationId, ...DEFAULTS, ...patch })
    .onConflictDoUpdate({
      target: [schema.commentSettings.organizationId],
      set: { ...patch, updatedAt: new Date() },
    });
}
