-- Historial de servicios/compras por contacto (lead_item). Tabla nueva: nada cambia para quien no la use.
-- Respaldo inicial: una fila por cada cita real ya existente (misma regla que recordBookingOnLead), idempotente por booking_id.
-- Reversa manual: DROP TABLE lead_item;
CREATE TABLE IF NOT EXISTS "lead_item" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"catalog_item_id" text,
	"booking_id" text,
	"concept" text NOT NULL,
	"amount_cents" integer,
	"currency" text,
	"status" text DEFAULT 'interesado' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"occurred_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lead_item" ADD CONSTRAINT "lead_item_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lead_item" ADD CONSTRAINT "lead_item_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lead_item" ADD CONSTRAINT "lead_item_catalog_item_id_catalog_item_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_item"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lead_item" ADD CONSTRAINT "lead_item_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lead_item_booking_uq" ON "lead_item" USING btree ("booking_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_item_contact_idx" ON "lead_item" USING btree ("organization_id","contact_id","occurred_at");
--> statement-breakpoint
INSERT INTO "lead_item" ("id", "organization_id", "contact_id", "catalog_item_id", "booking_id", "concept", "status", "source", "occurred_at")
SELECT 'li_' || substr(md5(b."id"), 1, 20), b."organization_id", b."contact_id",
       (SELECT s."catalog_item_id" FROM "agenda_service" s WHERE s."organization_id" = b."organization_id" AND s."name" = b."service_name" LIMIT 1),
       b."id", b."service_name", 'agendado', 'cita', b."scheduled_at"
FROM "booking" b
WHERE b."kind" = 'session' AND b."contact_id" IS NOT NULL AND b."service_name" IS NOT NULL
  AND b."location_id" IS NULL AND b."is_test" = false
ON CONFLICT ("booking_id") DO NOTHING;
