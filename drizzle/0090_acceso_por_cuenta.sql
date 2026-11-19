-- Reversible: ALTER TABLE member DROP COLUMN disabled_at;
ALTER TABLE "member" ADD COLUMN IF NOT EXISTS "disabled_at" timestamp;
