-- Catálogo: «con videollamada» por artículo. La cita de un servicio con esta marca sale con su propio enlace de Google Meet (conector google-meet); apagado = el conector general de Ajustes → Agenda, como siempre.
-- Idempotente. Reversa manual: ALTER TABLE "catalog_item" DROP COLUMN "video_call";
ALTER TABLE "catalog_item" ADD COLUMN IF NOT EXISTS "video_call" boolean NOT NULL DEFAULT false;
