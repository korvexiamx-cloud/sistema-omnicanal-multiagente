-- Mensajes privados 1 a 1 en el chat de equipo: cada uno es un `team` de tipo 'direct' con dos miembros.
-- Reversa manual: DELETE FROM team WHERE kind = 'direct'; ALTER TABLE team DROP COLUMN kind;
ALTER TABLE "team" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'group' NOT NULL;
