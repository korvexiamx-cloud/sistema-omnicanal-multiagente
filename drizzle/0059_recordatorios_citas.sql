ALTER TABLE "booking" ADD COLUMN "reminder_3d_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "reminder_1d_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "reminder_1h_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminders_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminder_3d_message" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminder_3d_template_id" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminder_1d_message" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminder_1d_template_id" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminder_1h_message" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminder_1h_template_id" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD CONSTRAINT "calendar_settings_reminder_3d_template_id_template_id_fk" FOREIGN KEY ("reminder_3d_template_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD CONSTRAINT "calendar_settings_reminder_1d_template_id_template_id_fk" FOREIGN KEY ("reminder_1d_template_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD CONSTRAINT "calendar_settings_reminder_1h_template_id_template_id_fk" FOREIGN KEY ("reminder_1h_template_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;