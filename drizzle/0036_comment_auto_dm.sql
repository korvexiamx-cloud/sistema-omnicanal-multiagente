CREATE TABLE "comment_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"auto_dm_enabled" boolean DEFAULT false NOT NULL,
	"auto_dm_facebook" boolean DEFAULT true NOT NULL,
	"auto_dm_instagram" boolean DEFAULT true NOT NULL,
	"auto_dm_text" text,
	"auto_dm_keywords" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comment" ADD COLUMN "auto_dm_status" text;--> statement-breakpoint
ALTER TABLE "comment" ADD COLUMN "auto_dm_error" text;--> statement-breakpoint
ALTER TABLE "comment" ADD COLUMN "auto_dm_at" timestamp;--> statement-breakpoint
ALTER TABLE "comment_settings" ADD CONSTRAINT "comment_settings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "comment_settings_org_uq" ON "comment_settings" USING btree ("organization_id");