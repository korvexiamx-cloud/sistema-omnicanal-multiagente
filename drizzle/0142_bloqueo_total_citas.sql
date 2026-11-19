-- Bloqueo TOTAL de citas por negocio (Ajustes → Agenda → «Bloquear todas las citas»).
-- Apagado por defecto: ningún negocio existente cambia de comportamiento.
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "appointments_blocked" boolean DEFAULT false NOT NULL;
