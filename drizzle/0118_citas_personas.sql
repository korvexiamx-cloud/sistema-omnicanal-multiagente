-- Varias personas en una cita + una sola cita activa por contacto (esta regla vive en código, no en la base).
-- Todo con valor de fábrica que deja las cosas como estaban: 1 persona, sin minutos extra, precio fijo.
-- Reversa manual: ALTER TABLE booking DROP COLUMN party_size, DROP COLUMN companions;
--   ALTER TABLE agenda_service DROP COLUMN extra_minutes_per_person, DROP COLUMN price_per_person;
--   ALTER TABLE offered_slot DROP COLUMN party_size;
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "party_size" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "companions" text;
--> statement-breakpoint
ALTER TABLE "agenda_service" ADD COLUMN IF NOT EXISTS "extra_minutes_per_person" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "agenda_service" ADD COLUMN IF NOT EXISTS "price_per_person" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN IF NOT EXISTS "party_size" integer DEFAULT 1 NOT NULL;
