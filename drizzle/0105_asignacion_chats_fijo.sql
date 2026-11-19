-- Asignación de chats nuevos «siempre a una misma persona»: columna nueva y nula, no cambia nada existente.
-- Reversa manual: ALTER TABLE organization DROP COLUMN assign_fixed_user_id;
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "assign_fixed_user_id" text;
