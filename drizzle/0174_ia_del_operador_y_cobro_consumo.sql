-- el operador controla la IA y la voz al 100%: las cuentas de autoservicio que quedaron «pendiente» pasan a la IA/voz del operador (el cliente ya no elige ni carga llaves). Las que eligieron «own» no se tocan. Idempotente.
UPDATE "organization" SET "ai_source" = 'operator' WHERE "ai_source" = 'pendiente';
UPDATE "organization" SET "voice_source" = 'operator' WHERE "voice_source" = 'pendiente';
-- Registro de hasta cuándo se cobró el consumo. DEFAULT now(): los negocios que ya existían arrancan hoy, así su historial anterior (que ya cobraste a mano) NO se cobra otra vez.
-- Reversa manual: ALTER TABLE "organization" DROP COLUMN "usage_billed_upto", DROP COLUMN "usage_billed_ref";
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "usage_billed_upto" timestamp NOT NULL DEFAULT now();
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "usage_billed_ref" text;
