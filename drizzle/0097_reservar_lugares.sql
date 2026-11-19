-- Reversible: ALTER TABLE booking DROP COLUMN location_id; ALTER TABLE offered_slot DROP COLUMN location_id;
--   ALTER TABLE agenda_location DROP COLUMN bookable, DROP COLUMN rental_minutes, DROP COLUMN rental_step_minutes,
--     DROP COLUMN hourly_price_cents, DROP COLUMN price_currency;
--   y recrear booking_org_active_slot_uq sin location_id.
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "bookable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "rental_minutes" jsonb;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "rental_step_minutes" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "hourly_price_cents" integer;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "price_currency" text DEFAULT 'MXN' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "location_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."agenda_location"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN IF NOT EXISTS "location_id" text;--> statement-breakpoint
-- Anti doble-booking: ahora por (profesional, lugar, instante). Sin esto dos canchas distintas a la misma hora chocarían.
DROP INDEX IF EXISTS "booking_org_active_slot_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "booking_org_active_slot_uq" ON "booking" USING btree ("organization_id", coalesce("professional_id", ''), coalesce("location_id", ''), "scheduled_at") WHERE "status" in ('agendada','realizada') and "is_test" = false;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "booking_org_location_idx" ON "booking" USING btree ("organization_id", "location_id", "scheduled_at");
