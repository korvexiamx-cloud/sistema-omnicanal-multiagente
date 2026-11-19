ALTER TABLE "catalog_item" DROP COLUMN "image_url";--> statement-breakpoint
ALTER TABLE "catalog_item" ADD COLUMN "image_mime" text;
