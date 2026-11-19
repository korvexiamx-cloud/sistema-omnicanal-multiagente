-- Módulos activos por cuenta (ids de src/modules/). NULL = ninguno: nadie cambia de comportamiento. Idempotente.
-- Reversa manual: ALTER TABLE "organization" DROP COLUMN "modules";
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "modules" jsonb;
