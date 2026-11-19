-- El sistema entiende (sin IA) los PDF, CSV y fotos que manda el cliente. Interruptor por negocio, APAGADO por defecto,
-- y la lectura guardada en el adjunto. Columnas nuevas y nullable/con default: nada existente cambia.
-- Reversa manual: ALTER TABLE organization DROP COLUMN doc_understanding_enabled; ALTER TABLE media_asset DROP COLUMN analysis;
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "doc_understanding_enabled" boolean NOT NULL DEFAULT false;
ALTER TABLE "media_asset" ADD COLUMN IF NOT EXISTS "analysis" jsonb;
