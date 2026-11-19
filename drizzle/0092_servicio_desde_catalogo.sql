-- Reversible: ALTER TABLE agenda_service DROP COLUMN catalog_item_id;
ALTER TABLE "agenda_service" ADD COLUMN IF NOT EXISTS "catalog_item_id" text;
--> statement-breakpoint
ALTER TABLE "agenda_service" ADD CONSTRAINT "agenda_service_catalog_item_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_item"("id") ON DELETE set null ON UPDATE no action;
