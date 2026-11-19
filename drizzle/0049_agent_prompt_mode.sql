ALTER TABLE "agent_profile" ADD COLUMN "prompt_mode" text DEFAULT 'structured' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "raw_prompt" text;