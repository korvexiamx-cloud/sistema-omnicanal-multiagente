-- Restaura el giro del negocio OPCIONAL (utilidades del menú). NULL = sin elegir = genérico: nada cambia para nadie.
-- La 0155 lo retiró; esta lo vuelve a crear vacío. Idempotente.
-- Reversa manual: ALTER TABLE "organization" DROP COLUMN IF EXISTS "business_type";
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "business_type" text;
