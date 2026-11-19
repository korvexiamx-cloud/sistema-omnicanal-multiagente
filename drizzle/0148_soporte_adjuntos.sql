-- Chat de Soporte: adjuntos y stickers. Columnas nuevas y nullable: nada existente cambia.
-- Reversa manual: ALTER TABLE support_message DROP COLUMN attachments; ALTER TABLE support_message DROP COLUMN sticker;
ALTER TABLE "support_message" ADD COLUMN IF NOT EXISTS "attachments" jsonb;
ALTER TABLE "support_message" ADD COLUMN IF NOT EXISTS "sticker" text;
