-- Reversible:
--   ALTER TABLE booking DROP COLUMN gcal_event_id, DROP COLUMN gcal_location_event_id;
--   DROP TABLE agenda_google_link;
CREATE TABLE IF NOT EXISTS "agenda_google_link" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"professional_id" text,
	"location_id" text,
	"google_email" text,
	"refresh_token_cipher" text NOT NULL,
	"refresh_token_iv" text NOT NULL,
	"refresh_token_tag" text NOT NULL,
	"calendar_id" text DEFAULT 'primary' NOT NULL,
	"status" text DEFAULT 'connected' NOT NULL,
	"last_synced_at" timestamp,
	"last_error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "agenda_google_link_one_owner" CHECK (("professional_id" IS NOT NULL) <> ("location_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "agenda_google_link" ADD CONSTRAINT "agenda_google_link_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_google_link" ADD CONSTRAINT "agenda_google_link_professional_id_fk" FOREIGN KEY ("professional_id") REFERENCES "public"."agenda_professional"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_google_link" ADD CONSTRAINT "agenda_google_link_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."agenda_location"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "agenda_google_link_pro_uq" ON "agenda_google_link" USING btree ("professional_id") WHERE "professional_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "agenda_google_link_loc_uq" ON "agenda_google_link" USING btree ("location_id") WHERE "location_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "gcal_event_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "gcal_location_event_id" text;
