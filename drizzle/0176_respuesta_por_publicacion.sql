-- Regla de respuesta por publicación (comentarios). Idempotente.
-- Reversa manual: DROP TABLE "comment_post_rule";
CREATE TABLE IF NOT EXISTS "comment_post_rule" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "channel" text NOT NULL,
  "post_id" text NOT NULL,
  "public_reply_mode" text,
  "public_reply_text" text,
  "ai_reply_prompt" text,
  "auto_dm_mode" text,
  "auto_dm_text" text,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "comment_post_rule_uq" ON "comment_post_rule" ("organization_id", "channel", "post_id");
