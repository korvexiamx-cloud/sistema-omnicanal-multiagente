-- better-auth 1.7 exige invitation.createdAt (sin ella, SCHEMA_MISMATCH y el dashboard cae). Idempotente.
-- Reversa manual: ALTER TABLE "invitation" DROP COLUMN "created_at";
ALTER TABLE "invitation" ADD COLUMN IF NOT EXISTS "created_at" timestamp DEFAULT now() NOT NULL;
