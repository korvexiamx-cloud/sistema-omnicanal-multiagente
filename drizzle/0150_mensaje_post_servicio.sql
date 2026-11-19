-- Mensaje de «¿cómo te fue?» después de la cita (Ajustes → Agenda).
-- Apagado por defecto: ningún negocio existente cambia de comportamiento.
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "post_service_enabled" boolean NOT NULL DEFAULT false;
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "post_service_message" text;
