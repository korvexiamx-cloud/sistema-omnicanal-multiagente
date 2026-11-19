-- La intención (prioridad) del trato puede fijarla una persona desde la ficha de la conversación; TRUE = el cálculo automático no la pisa.
-- Idempotente. Reversa manual: ALTER TABLE "lead" DROP COLUMN "priority_manual";
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "priority_manual" boolean DEFAULT false NOT NULL;
