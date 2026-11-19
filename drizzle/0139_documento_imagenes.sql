-- Imágenes del documento (Facturador): hasta 4 fotos que se ven en la hoja y en el PDF de una cotización, recibo o factura.
-- Cada elemento: {"assetId": "invoice-img-…", "mime": "image/jpeg"}. Reversa manual: ALTER TABLE "invoice" DROP COLUMN "images";
ALTER TABLE "invoice" ADD COLUMN IF NOT EXISTS "images" jsonb NOT NULL DEFAULT '[]'::jsonb;
