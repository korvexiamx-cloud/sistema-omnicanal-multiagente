-- 026 Chat de equipo mejorado. Solo agrega columnas con default o nulas: los mensajes existentes no cambian.
-- Reversa manual: ALTER TABLE team_message DROP COLUMN refs, DROP COLUMN attachments; ALTER TABLE member DROP COLUMN last_seen_at;
ALTER TABLE "member" ADD COLUMN "last_seen_at" timestamp;--> statement-breakpoint
ALTER TABLE "team_message" ADD COLUMN "refs" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "team_message" ADD COLUMN "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;