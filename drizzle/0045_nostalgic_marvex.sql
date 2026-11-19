CREATE TABLE "kb_nocodb_source" (
	"id" text PRIMARY KEY NOT NULL,
	"kb_entry_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"base_url" text NOT NULL,
	"table_id" text NOT NULL,
	"view_id" text,
	"api_token_cipher" text NOT NULL,
	"api_token_iv" text NOT NULL,
	"api_token_tag" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kb_entry" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "kb_entry" ADD COLUMN "storage_path" text;--> statement-breakpoint
ALTER TABLE "kb_entry" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "kb_entry" ADD COLUMN "sync_status" text;--> statement-breakpoint
ALTER TABLE "kb_entry" ADD COLUMN "sync_error" text;--> statement-breakpoint
ALTER TABLE "kb_entry" ADD COLUMN "last_synced_at" timestamp;--> statement-breakpoint
ALTER TABLE "kb_nocodb_source" ADD CONSTRAINT "kb_nocodb_source_kb_entry_id_kb_entry_id_fk" FOREIGN KEY ("kb_entry_id") REFERENCES "public"."kb_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_nocodb_source" ADD CONSTRAINT "kb_nocodb_source_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kb_nocodb_source_entry_uq" ON "kb_nocodb_source" USING btree ("kb_entry_id");