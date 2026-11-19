ALTER TABLE "contact" ADD COLUMN "photo_path" text;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN "photo_updated_at" timestamp;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN "photo_checked_at" timestamp;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN "photo_manual" boolean DEFAULT false NOT NULL;