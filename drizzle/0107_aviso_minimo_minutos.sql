-- Aviso mínimo de la agenda en MINUTOS (Negocio → Agenda: minutos, horas o días). Se rellena desde la columna de horas.
-- Reversa manual: ALTER TABLE calendar_settings DROP COLUMN min_notice_minutes;
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "min_notice_minutes" integer;--> statement-breakpoint
UPDATE "calendar_settings" SET "min_notice_minutes" = "min_notice_hours" * 60 WHERE "min_notice_minutes" IS NULL;
