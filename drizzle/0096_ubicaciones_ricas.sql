-- Reversible: DROP TABLE agenda_location_media;
--   ALTER TABLE agenda_location DROP COLUMN description, DROP COLUMN features, DROP COLUMN capacity,
--     DROP COLUMN pricing_note, DROP COLUMN google_maps_url, DROP COLUMN apple_maps_url;
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "description" text;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "features" jsonb;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "capacity" integer;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "pricing_note" text;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "google_maps_url" text;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD COLUMN IF NOT EXISTS "apple_maps_url" text;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "agenda_location_media" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"location_id" text NOT NULL,
	"kind" text NOT NULL,
	"mime" text NOT NULL,
	"asset_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "agenda_location_media" ADD CONSTRAINT "agenda_location_media_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_location_media" ADD CONSTRAINT "agenda_location_media_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."agenda_location"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agenda_location_media_loc_idx" ON "agenda_location_media" USING btree ("location_id","position");
