-- Reversible: ALTER TABLE organization DROP COLUMN voice_cost_multiplier;
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "voice_cost_multiplier" double precision DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT IF EXISTS "organization_voice_cost_multiplier_min";
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_voice_cost_multiplier_min" CHECK ("voice_cost_multiplier" >= 1);
