-- Etapa del pipeline a la que pasa el trato al agendar una cita (Negocio → Agenda). NULL = el avance de siempre (una etapa abierta).
-- Reversa manual: ALTER TABLE calendar_settings DROP COLUMN after_booking_stage_id;
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "after_booking_stage_id" text;
