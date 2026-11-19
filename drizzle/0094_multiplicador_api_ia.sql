-- Reversible: ALTER TABLE organization DROP COLUMN ai_cost_multiplier;
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "ai_cost_multiplier" double precision DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_ai_cost_multiplier_min" CHECK ("ai_cost_multiplier" >= 1);
