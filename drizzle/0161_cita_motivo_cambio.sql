-- Motivo (interno, opcional) con el que alguien del equipo canceló o reprogramó una cita desde el CRM. NULL = sin motivo.
-- Idempotente. Reversa manual: ALTER TABLE "booking" DROP COLUMN "change_reason"; (los motivos guardados se pierden).
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "change_reason" text;
