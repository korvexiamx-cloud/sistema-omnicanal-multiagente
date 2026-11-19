ALTER TABLE "agent_profile" ADD COLUMN "retargeting_skip_handoff" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "retargeting_stage_ids" jsonb;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "inactivity_skip_handoff" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "inactivity_stage_ids" jsonb;
