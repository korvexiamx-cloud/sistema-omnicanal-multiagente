-- Pagos manuales (efectivo, transferencia, terminal…): se registran sin pasar por Stripe y suman en «Cobrado».
-- Tabla nueva: nada cambia para quien no la use.
-- Reversa manual: DROP TABLE manual_payment;
CREATE TABLE IF NOT EXISTS "manual_payment" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"lead_item_id" text,
	"amount_cents" integer NOT NULL,
	"currency" text NOT NULL,
	"method" text NOT NULL,
	"paid_at" timestamp NOT NULL,
	"note" text,
	"created_by_user_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "manual_payment" ADD CONSTRAINT "manual_payment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "manual_payment" ADD CONSTRAINT "manual_payment_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "manual_payment" ADD CONSTRAINT "manual_payment_lead_item_id_lead_item_id_fk" FOREIGN KEY ("lead_item_id") REFERENCES "public"."lead_item"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "manual_payment" ADD CONSTRAINT "manual_payment_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "manual_payment_org_paid_idx" ON "manual_payment" USING btree ("organization_id","paid_at");
