ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "max_locations" integer;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "billing_plan" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price_cents" integer NOT NULL,
	"currency" text DEFAULT 'MXN' NOT NULL,
	"billing_cycle" text,
	"max_users" integer,
	"max_locations" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "billing_plan" DROP CONSTRAINT IF EXISTS "billing_plan_organization_id_organization_id_fk";--> statement-breakpoint
ALTER TABLE "billing_plan" ADD CONSTRAINT "billing_plan_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "billing_plan_org_idx" ON "billing_plan" USING btree ("organization_id");--> statement-breakpoint
INSERT INTO "billing_plan" ("id", "organization_id", "name", "price_cents", "currency")
SELECT c."id", c."organization_id", c."name", c."price_cents", coalesce(c."currency", 'MXN')
FROM "catalog_item" c
WHERE c."price_cents" IS NOT NULL
  AND c."id" IN (SELECT o."plan_catalog_item_id" FROM "organization" o WHERE o."plan_catalog_item_id" IS NOT NULL)
ON CONFLICT DO NOTHING;
