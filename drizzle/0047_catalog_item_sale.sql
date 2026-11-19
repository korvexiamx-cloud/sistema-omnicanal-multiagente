CREATE TABLE "catalog_item_sale" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"catalog_item_id" text,
	"item_name" text NOT NULL,
	"price_cents" integer,
	"currency" text,
	"contact_id" text NOT NULL,
	"sold_by_user_id" text,
	"notes" text,
	"sold_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_item_sale" ADD CONSTRAINT "catalog_item_sale_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_item_sale" ADD CONSTRAINT "catalog_item_sale_catalog_item_id_catalog_item_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_item_sale" ADD CONSTRAINT "catalog_item_sale_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_item_sale" ADD CONSTRAINT "catalog_item_sale_sold_by_user_id_user_id_fk" FOREIGN KEY ("sold_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_item_sale_org_idx" ON "catalog_item_sale" USING btree ("organization_id","sold_at");--> statement-breakpoint
CREATE INDEX "catalog_item_sale_item_idx" ON "catalog_item_sale" USING btree ("catalog_item_id");--> statement-breakpoint
CREATE INDEX "catalog_item_sale_contact_idx" ON "catalog_item_sale" USING btree ("contact_id");