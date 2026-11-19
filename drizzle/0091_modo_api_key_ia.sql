-- Reversible: ALTER TABLE ai_credentials DROP COLUMN provided_by;
ALTER TABLE "ai_credentials" ADD COLUMN IF NOT EXISTS "provided_by" text DEFAULT 'client' NOT NULL;
