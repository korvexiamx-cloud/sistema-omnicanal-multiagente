-- Modo del agente por agente: 'legacy' (atajos de código antes del modelo, como siempre) o 'agent' (el modelo decide con las acciones de agenda; el código conserva solo las barreras duras). Idempotente.
-- Reversa manual: ALTER TABLE "agent_profile" DROP COLUMN "agent_mode";
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "agent_mode" text NOT NULL DEFAULT 'legacy';
