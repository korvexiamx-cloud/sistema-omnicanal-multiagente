-- Marca de que ya se mandó el «¿cómo te fue?» después de una venta (negocios sin citas).
-- NULL = no se ha mandado. Ningún negocio existente cambia de comportamiento.
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "post_sale_sent_at" timestamp;
