-- El giro del negocio (utilidades por giro) se retiró: el núcleo es neutral de giro. Idempotente.
-- Las plantillas ya creadas en report_template NO se tocan.
-- Reversa manual: ALTER TABLE "organization" ADD COLUMN "business_type" text; (el valor elegido no se recupera).
ALTER TABLE "organization" DROP COLUMN IF EXISTS "business_type";
