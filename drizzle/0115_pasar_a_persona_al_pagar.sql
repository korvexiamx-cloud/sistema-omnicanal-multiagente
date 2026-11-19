-- Pasar a una persona al mandar el link de pago / al confirmarse el pago: agent_profile.handoff_on_payment_link y handoff_on_payment_paid (default false).
-- Nada cambia para quien no lo use.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN handoff_on_payment_link, DROP COLUMN handoff_on_payment_paid;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "handoff_on_payment_link" boolean DEFAULT false NOT NULL;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "handoff_on_payment_paid" boolean DEFAULT false NOT NULL;
