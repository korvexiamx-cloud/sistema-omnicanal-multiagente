-- Nota de «Días sin atención» (Ajustes → Agenda): por qué el negocio no atiende ciertos días.
-- Opcional y vacía por defecto: ningún negocio existente cambia de comportamiento.
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "closed_days_note" text;
