CREATE TABLE "agenda_professional" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"user_id" text,
	"weekly_hours" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agenda_service" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"professional_ids" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "booking_org_active_slot_uq";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "professional_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "service_name" text;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN "service_name" text;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN "duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN "professional_id" text;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD CONSTRAINT "agenda_professional_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD CONSTRAINT "agenda_professional_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_service" ADD CONSTRAINT "agenda_service_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agenda_professional_org_name_uq" ON "agenda_professional" USING btree ("organization_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "agenda_service_org_name_uq" ON "agenda_service" USING btree ("organization_id","name");--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_professional_id_agenda_professional_id_fk" FOREIGN KEY ("professional_id") REFERENCES "public"."agenda_professional"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_org_active_slot_uq" ON "booking" USING btree ("organization_id",coalesce("professional_id", ''),"scheduled_at") WHERE "booking"."status" in ('agendada','realizada') and "booking"."is_test" = false;