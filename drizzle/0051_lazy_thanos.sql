CREATE TABLE "bulk_message_campaign" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"template_id" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"created_by_user_id" text,
	"total_count" integer DEFAULT 0 NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"skipped_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "bulk_message_recipient" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"campaign_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"conversation_id" text,
	"variables" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"error_message" text,
	"message_id" text,
	"sent_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "bulk_message_campaign" ADD CONSTRAINT "bulk_message_campaign_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_message_campaign" ADD CONSTRAINT "bulk_message_campaign_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_message_campaign" ADD CONSTRAINT "bulk_message_campaign_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_message_recipient" ADD CONSTRAINT "bulk_message_recipient_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_message_recipient" ADD CONSTRAINT "bulk_message_recipient_campaign_id_bulk_message_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."bulk_message_campaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_message_recipient" ADD CONSTRAINT "bulk_message_recipient_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_message_recipient" ADD CONSTRAINT "bulk_message_recipient_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_message_recipient" ADD CONSTRAINT "bulk_message_recipient_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bulk_campaign_org_created_idx" ON "bulk_message_campaign" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "bulk_recipient_campaign_status_idx" ON "bulk_message_recipient" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "bulk_recipient_campaign_contact_uq" ON "bulk_message_recipient" USING btree ("campaign_id","contact_id");