-- Retargeting y seguimiento por inactividad eligen CADA UNO: texto fijo (false) o reescrito por la IA (true).
-- Antes era un solo interruptor (followup_ai); se copia a los dos para que nada cambie al desplegar.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN retargeting_ai, DROP COLUMN inactivity_ai;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "retargeting_ai" boolean NOT NULL DEFAULT false;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "inactivity_ai" boolean NOT NULL DEFAULT false;
UPDATE "agent_profile" SET "retargeting_ai" = "followup_ai", "inactivity_ai" = "followup_ai" WHERE "followup_ai" = true;
