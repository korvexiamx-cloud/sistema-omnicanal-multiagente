ALTER TABLE "organization" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "suspended_at" timestamp;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "plan_amount_cents" integer;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "plan_currency" text DEFAULT 'MXN';--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "billing_cycle" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "next_payment_due_at" timestamp;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "last_payment_at" timestamp;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "billing_notes" text;