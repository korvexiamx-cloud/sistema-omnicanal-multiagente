-- Primera visita: personas que atienden primero a los clientes nuevos (se turnan una y una). NULL/[] = sin regla. Idempotente.
-- Reversa manual: ALTER TABLE "organization" DROP COLUMN "first_visit_professional_ids";
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "first_visit_professional_ids" jsonb;
