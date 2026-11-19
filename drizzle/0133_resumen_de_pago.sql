-- Resumen completo de un pago (todo opcional): opciones de la marca y datos del pago de cada documento.
-- Reversa manual: ALTER TABLE invoice_profile DROP COLUMN receipt_options; ALTER TABLE invoice DROP COLUMN payment_info;
ALTER TABLE "invoice_profile" ADD COLUMN IF NOT EXISTS "receipt_options" jsonb;
--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN IF NOT EXISTS "payment_info" jsonb;
