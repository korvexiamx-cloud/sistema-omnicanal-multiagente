-- Mensajes fijos propios del negocio (título + texto) que el agente manda tal cual cuando la situación coincide.
-- Columna nueva y nula: NULL = ninguno.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN custom_messages;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "custom_messages" jsonb;
