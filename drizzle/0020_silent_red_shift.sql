CREATE TABLE "payment_link" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"lead_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"stripe_payment_link_id" text NOT NULL,
	"url" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"paid_at" timestamp,
	CONSTRAINT "payment_link_stripe_payment_link_id_unique" UNIQUE("stripe_payment_link_id")
);
--> statement-breakpoint
CREATE TABLE "stripe_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"secret_key_cipher" text NOT NULL,
	"secret_key_iv" text NOT NULL,
	"secret_key_tag" text NOT NULL,
	"webhook_secret_cipher" text,
	"webhook_secret_iv" text,
	"webhook_secret_tag" text,
	"webhook_token" text NOT NULL,
	"auto_send_stage_id" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_link" ADD CONSTRAINT "payment_link_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_link" ADD CONSTRAINT "payment_link_lead_id_lead_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."lead"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_link" ADD CONSTRAINT "payment_link_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stripe_credentials" ADD CONSTRAINT "stripe_credentials_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stripe_credentials" ADD CONSTRAINT "stripe_credentials_auto_send_stage_id_pipeline_stage_id_fk" FOREIGN KEY ("auto_send_stage_id") REFERENCES "public"."pipeline_stage"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_link_org_lead_idx" ON "payment_link" USING btree ("organization_id","lead_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stripe_credentials_org_uq" ON "stripe_credentials" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stripe_credentials_webhook_token_uq" ON "stripe_credentials" USING btree ("webhook_token");