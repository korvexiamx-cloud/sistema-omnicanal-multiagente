-- Interruptor por agente: ¿puede mandar links de pago? De fábrica SÍ (nadie cambia). Un agente que solo lleva a la gente a su cuenta (el pago se hace dentro del CRM) lo apaga y la acción de cobro deja de existir para él. Idempotente.
-- Reversa manual: ALTER TABLE "agent_profile" DROP COLUMN "payment_links_enabled";
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "payment_links_enabled" boolean NOT NULL DEFAULT true;
