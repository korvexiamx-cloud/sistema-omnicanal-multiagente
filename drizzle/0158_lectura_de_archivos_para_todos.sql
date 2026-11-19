-- La lectura de archivos del cliente (PDF, CSV, Excel, Word, fotos y videos, sin IA) se abre a TODOS los negocios:
-- el interruptor `doc_understanding_enabled` pasa a ENCENDIDO por defecto y los negocios que ya existían se encienden.
-- Cada negocio puede apagarlo en Agente IA → Documentos / Imágenes y videos. Re-ejecutable.
-- Reversa manual: ALTER TABLE organization ALTER COLUMN doc_understanding_enabled SET DEFAULT false;
ALTER TABLE "organization" ALTER COLUMN "doc_understanding_enabled" SET DEFAULT true;
UPDATE "organization" SET "doc_understanding_enabled" = true WHERE "doc_understanding_enabled" = false;
