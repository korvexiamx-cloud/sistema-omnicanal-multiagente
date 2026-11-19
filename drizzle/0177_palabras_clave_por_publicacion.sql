-- Palabras clave por publicación (comentarios). Idempotente.
-- Reversa manual: ALTER TABLE "comment_post_rule" DROP COLUMN "keywords";
ALTER TABLE "comment_post_rule" ADD COLUMN IF NOT EXISTS "keywords" text;
