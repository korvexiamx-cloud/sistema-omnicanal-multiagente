-- Mensajes de reagendamiento y cancelación de cita personalizables (Negocio → Agenda). Columnas nuevas y nulas: NULL = plantilla por defecto.
-- Reversa manual: ALTER TABLE calendar_settings DROP COLUMN reschedule_message, DROP COLUMN cancel_message;
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "reschedule_message" text;
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "cancel_message" text;
