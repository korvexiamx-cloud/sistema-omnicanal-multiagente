-- Mensaje de confirmación de cita personalizable (Negocio → Agenda). Columna nueva y nula: NULL = plantilla por defecto.
-- Reversa manual: ALTER TABLE calendar_settings DROP COLUMN confirmation_message;
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "confirmation_message" text;
