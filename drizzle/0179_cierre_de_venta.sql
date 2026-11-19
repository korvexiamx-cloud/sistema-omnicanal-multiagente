-- Cierre de venta por código: el cobro recuerda qué artículo del catálogo se cobró y el negocio decide si al pagarse se registra la venta y se descuenta inventario. Idempotente.
-- Reversa manual: ALTER TABLE "payment_link" DROP COLUMN "catalog_item_id"; ALTER TABLE "organization" DROP COLUMN "auto_record_sales";
ALTER TABLE "payment_link" ADD COLUMN IF NOT EXISTS "catalog_item_id" text;
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "auto_record_sales" boolean NOT NULL DEFAULT false;
