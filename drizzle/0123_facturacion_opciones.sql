-- Facturación: (1) cada artículo del catálogo dice si es FACTURABLE (de fábrica sí: nada cambia para lo que ya existe) y
-- (2) recibo AUTOMÁTICO al procesarse un pago (OPCIONAL y APAGADO por defecto).
-- Reversa manual: ALTER TABLE catalog_item DROP COLUMN invoiceable; ALTER TABLE invoice_profile DROP COLUMN auto_receipt_on_payment;
ALTER TABLE "catalog_item" ADD COLUMN IF NOT EXISTS "invoiceable" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoice_profile" ADD COLUMN IF NOT EXISTS "auto_receipt_on_payment" boolean DEFAULT false NOT NULL;
