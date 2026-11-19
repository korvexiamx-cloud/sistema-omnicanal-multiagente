-- Fuente de la IA y de la voz por negocio: quién paga cada una. NULL = como siempre (la key del negocio si la hay, si no la de la instancia): ningún negocio existente cambia.
-- Los negocios de autoservicio nacen en 'pendiente' (sin IA ni voz hasta que el cliente elija: 'own' = su propia key, 'operator' = la del operador, que se cobra aparte). Idempotente.
-- Reversa manual: ALTER TABLE "organization" DROP COLUMN "ai_source", DROP COLUMN "voice_source";
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "ai_source" text;
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "voice_source" text;
DO $$ BEGIN
  ALTER TABLE "organization" ADD CONSTRAINT "organization_ai_source_chk" CHECK ("ai_source" IS NULL OR "ai_source" IN ('pendiente','own','operator'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "organization" ADD CONSTRAINT "organization_voice_source_chk" CHECK ("voice_source" IS NULL OR "voice_source" IN ('pendiente','own','operator'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
