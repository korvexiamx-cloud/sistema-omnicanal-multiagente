CREATE TABLE "agenda_location" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"weekly_hours" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "agenda_location" ADD CONSTRAINT "agenda_location_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agenda_location_org_name_uq" ON "agenda_location" USING btree ("organization_id","name");--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD CONSTRAINT "agenda_professional_location_id_agenda_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."agenda_location"("id") ON DELETE set null ON UPDATE no action;