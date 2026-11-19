CREATE SEQUENCE IF NOT EXISTS "client_payment_folio_seq";--> statement-breakpoint
CREATE TABLE "client_payment" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"folio" integer DEFAULT nextval('client_payment_folio_seq') NOT NULL,
	"amount_cents" integer NOT NULL,
	"currency" text DEFAULT 'MXN' NOT NULL,
	"plan_name" text,
	"method" text,
	"period_from" timestamp,
	"period_to" timestamp,
	"notes" text,
	"paid_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "client_payment" ADD CONSTRAINT "client_payment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "client_payment_folio_uq" ON "client_payment" USING btree ("folio");--> statement-breakpoint
CREATE INDEX "client_payment_org_idx" ON "client_payment" USING btree ("organization_id","paid_at");--> statement-breakpoint
INSERT INTO "client_payment" ("id", "organization_id", "amount_cents", "currency", "plan_name", "period_to", "notes", "paid_at")
SELECT 'cpay_' || substr(md5(o."id" || 'previo'), 1, 21), o."id", o."plan_amount_cents", coalesce(o."plan_currency", 'MXN'),
  (SELECT c."name" FROM "catalog_item" c WHERE c."id" = o."plan_catalog_item_id"),
  o."next_payment_due_at", 'Pago anterior al historial (tomado del último pago registrado)', o."last_payment_at"
FROM "organization" o
WHERE o."last_payment_at" IS NOT NULL AND o."plan_amount_cents" IS NOT NULL AND o."plan_amount_cents" > 0
ON CONFLICT DO NOTHING;
