ALTER TABLE "catalog_item" ADD COLUMN "kind" text DEFAULT 'producto' NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_item" ADD COLUMN "attributes" jsonb;