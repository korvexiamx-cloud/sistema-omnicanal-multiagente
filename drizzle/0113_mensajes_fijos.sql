-- Mensajes fijos editables (despedida, cancelar, reagendar): agent_profile.fixed_messages. Columna nueva y nullable.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN fixed_messages;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "fixed_messages" jsonb;
