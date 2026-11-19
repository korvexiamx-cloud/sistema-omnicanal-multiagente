ALTER TABLE "agent_profile" ADD COLUMN "response_length" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "use_emojis" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "retargeting_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "retargeting_delay_hours" integer DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "retargeting_message" text;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "inactivity_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "inactivity_delay_minutes" integer DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "inactivity_message" text;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "inactivity_max_reminders" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "last_outbound_at" timestamp;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "retargeting_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "inactivity_reminders_sent" integer DEFAULT 0 NOT NULL;