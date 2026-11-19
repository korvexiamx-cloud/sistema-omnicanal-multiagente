-- Giro del negocio (Negocio → Marca): decide qué Utilidades aparecen en el menú y los valores de partida del asistente.
-- NULL = sin giro elegido (genérico). Reversa manual: ALTER TABLE "organization" DROP COLUMN "business_type";
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "business_type" text;
