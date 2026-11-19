-- Reglas de traspaso a una persona configurables por negocio (Agente → Automatización): frases del cliente que pasan
-- la conversación a alguien del equipo, decididas por el código antes del modelo. NULL = sin reglas (nada cambia).
-- Idempotente. Reversa manual: ALTER TABLE "agent_profile" DROP COLUMN "handoff_rules"; (las reglas guardadas se pierden).
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "handoff_rules" jsonb;
