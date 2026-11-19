ALTER TABLE "organization" ADD COLUMN "sign_ai_messages" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "auto_assign" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "assign_cursor" integer DEFAULT 0 NOT NULL;