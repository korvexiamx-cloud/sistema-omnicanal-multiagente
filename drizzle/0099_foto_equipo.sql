-- Foto del equipo (se ve en el chat de equipo). Columna nula: los equipos existentes no cambian.
-- Reversa manual: ALTER TABLE team DROP COLUMN photo_url;
ALTER TABLE "team" ADD COLUMN IF NOT EXISTS "photo_url" text;
