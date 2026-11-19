-- Pagos con varios proveedores (Stripe, Mercado Pago, PayPal). Todo aditivo y con default: lo existente es «stripe».
-- Reversa manual: ALTER TABLE payment_link DROP COLUMN provider; ALTER TABLE organization DROP COLUMN payment_provider;
--                 DROP TABLE mercadopago_credentials; DROP TABLE paypal_credentials;
ALTER TABLE "payment_link" ADD COLUMN IF NOT EXISTS "provider" text DEFAULT 'stripe' NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "payment_provider" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mercadopago_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"access_token_cipher" text NOT NULL,
	"access_token_iv" text NOT NULL,
	"access_token_tag" text NOT NULL,
	"webhook_secret_cipher" text,
	"webhook_secret_iv" text,
	"webhook_secret_tag" text,
	"webhook_token" text NOT NULL,
	"status" text DEFAULT 'connected' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "mercadopago_credentials" ADD CONSTRAINT "mercadopago_credentials_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mercadopago_credentials_org_uq" ON "mercadopago_credentials" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mercadopago_credentials_webhook_token_uq" ON "mercadopago_credentials" USING btree ("webhook_token");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paypal_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_cipher" text NOT NULL,
	"client_secret_iv" text NOT NULL,
	"client_secret_tag" text NOT NULL,
	"mode" text DEFAULT 'live' NOT NULL,
	"webhook_id" text,
	"webhook_token" text NOT NULL,
	"status" text DEFAULT 'connected' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "paypal_credentials" ADD CONSTRAINT "paypal_credentials_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "paypal_credentials_org_uq" ON "paypal_credentials" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "paypal_credentials_webhook_token_uq" ON "paypal_credentials" USING btree ("webhook_token");
