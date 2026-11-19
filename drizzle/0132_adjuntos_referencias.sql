-- Adjuntos de las respuestas del Conocimiento: productos/servicios, perfiles, lugares, enlaces y archivos
-- (lista JSON; NULL = sin adjuntos extra). Los mensajes fijos guardan los suyos dentro de custom_messages.
-- Reversa manual: ALTER TABLE kb_entry DROP COLUMN attachments;
ALTER TABLE "kb_entry" ADD COLUMN IF NOT EXISTS "attachments" jsonb;
