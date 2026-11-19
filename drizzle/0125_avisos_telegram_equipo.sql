-- Avisos por Telegram al equipo (cita agendada, pago, cliente que necesita ayuda): a quién llega cada uno.
-- Columna nueva y nula: NULL = los valores de fábrica (propietario y quien atiende).
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN notify_config;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "notify_config" jsonb;
