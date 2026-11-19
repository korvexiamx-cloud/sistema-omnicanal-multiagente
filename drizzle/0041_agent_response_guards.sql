ALTER TABLE "agent_profile" ADD COLUMN "avoid_repeats" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "never_silent" boolean DEFAULT true NOT NULL;
