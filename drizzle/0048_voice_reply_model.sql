ALTER TABLE "agent_profile" ADD COLUMN "voice_replies_enabled" boolean;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "tts_model" text;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "tts_voice" text;
