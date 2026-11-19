ALTER TABLE "conversation" ADD COLUMN "handoff_taken_at" timestamp;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "ai_return_note" text;--> statement-breakpoint
CREATE INDEX "conversation_org_handoff_idx" ON "conversation" USING btree ("organization_id","handoff_at") WHERE "conversation"."handoff_at" is not null;