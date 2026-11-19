-- Anuncios (Meta Ads) desde el CRM. Tablas nuevas y vacías: no cambia nada existente.
-- Reversa manual: DROP TABLE ad_campaign; DROP TABLE ads_credentials;
CREATE TABLE IF NOT EXISTS "ads_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"ad_account_id" text,
	"ad_account_name" text,
	"currency" text,
	"token_cipher" text NOT NULL,
	"token_iv" text NOT NULL,
	"token_tag" text NOT NULL,
	"status" text DEFAULT 'connected' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ad_campaign" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_by_user_id" text,
	"publication_id" text,
	"post_id" text NOT NULL,
	"name" text NOT NULL,
	"daily_budget_cents" integer NOT NULL,
	"days" integer NOT NULL,
	"audience" jsonb NOT NULL,
	"status" text NOT NULL,
	"meta_campaign_id" text,
	"meta_adset_id" text,
	"meta_ad_id" text,
	"error" text,
	"starts_at" timestamp,
	"ends_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ads_credentials" ADD CONSTRAINT "ads_credentials_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ad_campaign" ADD CONSTRAINT "ad_campaign_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ads_credentials_org_uq" ON "ads_credentials" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_campaign_org_idx" ON "ad_campaign" USING btree ("organization_id","created_at");
