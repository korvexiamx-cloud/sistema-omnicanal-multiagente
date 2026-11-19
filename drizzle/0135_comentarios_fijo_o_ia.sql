-- Comentarios FB/IG: la respuesta pública y el mensaje privado pueden ser un TEXTO FIJO o redactados por la IA.
-- public_reply_mode: off | ia | fijo (lo que ya tenía la IA encendida pasa a «ia»); auto_dm_mode: fijo | ia.
-- Reversa manual: ALTER TABLE comment_settings DROP COLUMN public_reply_mode, DROP COLUMN public_reply_text, DROP COLUMN auto_dm_mode;
ALTER TABLE "comment_settings" ADD COLUMN IF NOT EXISTS "public_reply_mode" text DEFAULT 'off' NOT NULL;
--> statement-breakpoint
ALTER TABLE "comment_settings" ADD COLUMN IF NOT EXISTS "public_reply_text" text;
--> statement-breakpoint
ALTER TABLE "comment_settings" ADD COLUMN IF NOT EXISTS "auto_dm_mode" text DEFAULT 'fijo' NOT NULL;
--> statement-breakpoint
UPDATE "comment_settings" SET "public_reply_mode" = 'ia' WHERE "ai_reply_enabled" = true AND "public_reply_mode" = 'off';
