-- Reacciones: la que pone el negocio a un mensaje del cliente (reaction_out), la que el cliente pone a un mensaje
-- (reaction_in), el «me gusta» del negocio a un comentario de Facebook (liked) y los modos automáticos por negocio.
-- Idempotente. Reversa manual: DROP de estas columnas.
ALTER TABLE "message" ADD COLUMN IF NOT EXISTS "reaction_out" text;
ALTER TABLE "message" ADD COLUMN IF NOT EXISTS "reaction_in" text;
ALTER TABLE "comment" ADD COLUMN IF NOT EXISTS "liked" boolean DEFAULT false NOT NULL;
ALTER TABLE "comment_settings" ADD COLUMN IF NOT EXISTS "reaction_message_mode" text DEFAULT 'off' NOT NULL;
ALTER TABLE "comment_settings" ADD COLUMN IF NOT EXISTS "reaction_comment_mode" text DEFAULT 'off' NOT NULL;
