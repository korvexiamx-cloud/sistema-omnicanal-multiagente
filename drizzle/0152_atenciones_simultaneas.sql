-- Reversible: ALTER TABLE agenda_location DROP COLUMN max_concurrent; ALTER TABLE agenda_professional DROP COLUMN place_numbers;
--   ALTER TABLE calendar_settings DROP COLUMN cluster_bookings;
-- Opcional y apagado por defecto: NULL = sin límite de atenciones simultáneas; false = no agrupar citas.
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "max_concurrent" integer;
--> statement-breakpoint
ALTER TABLE "agenda_location" DROP CONSTRAINT IF EXISTS "agenda_location_max_concurrent_min";
--> statement-breakpoint
ALTER TABLE "agenda_location" ADD CONSTRAINT "agenda_location_max_concurrent_min" CHECK ("max_concurrent" IS NULL OR "max_concurrent" >= 1);
--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "cluster_bookings" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN IF NOT EXISTS "place_numbers" jsonb;
