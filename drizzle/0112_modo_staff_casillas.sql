-- Modo staff por casillas: configuracion de las consultas del equipo (agent_profile.staff_config). Columna nueva y nullable: nada cambia para quien no la use.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN staff_config;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "staff_config" jsonb;
