-- Cotizaciones y ventas por miembro del equipo: cada documento del Facturador puede tener un responsable.
-- Los existentes lo heredan de quien los capturó (created_by_user_id).
-- Reversa manual: DROP INDEX invoice_org_responsible_idx; ALTER TABLE invoice DROP COLUMN responsible_user_id;
ALTER TABLE "invoice" ADD COLUMN IF NOT EXISTS "responsible_user_id" text;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "invoice" ADD CONSTRAINT "invoice_responsible_user_id_user_id_fk" FOREIGN KEY ("responsible_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
UPDATE "invoice" SET "responsible_user_id" = "created_by_user_id" WHERE "responsible_user_id" IS NULL AND "created_by_user_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoice_org_responsible_idx" ON "invoice" USING btree ("organization_id","responsible_user_id");
