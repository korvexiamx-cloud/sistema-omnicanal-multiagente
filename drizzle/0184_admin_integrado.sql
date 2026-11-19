-- Panel de administración integrado: lo que antes vivía en el SQLite del panel aparte pasa a Postgres.
-- Tablas de PLATAFORMA (no de un negocio): sin llave foránea a organization para que la contabilidad sobreviva
-- si un cliente se elimina. Idempotente. Reversa manual: DROP TABLE de cada tabla nueva y
-- ALTER TABLE "billing_plan" DROP COLUMN "max_agents".

-- Agentes de IA que incluye cada plan (antes se guardaba aparte en el panel).
ALTER TABLE "billing_plan" ADD COLUMN IF NOT EXISTS "max_agents" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stripe_payment" (
  "ref" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "org_name" text NOT NULL,
  "plan_id" text,
  "plan_name" text,
  "amount_cents" integer NOT NULL,
  "currency" text NOT NULL,
  "hidden" boolean DEFAULT false NOT NULL,
  "paid_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stripe_payment_paid_idx" ON "stripe_payment" ("paid_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stripe_payment_org_idx" ON "stripe_payment" ("organization_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stripe_event" (
  "id" text PRIMARY KEY NOT NULL,
  "at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payment_step" (
  "ref" text NOT NULL,
  "step" text NOT NULL,
  "result" text NOT NULL,
  "at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("ref", "step")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_paid" (
  "organization_id" text NOT NULL,
  "month" text NOT NULL,
  "paid_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id", "month")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reseller_license" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "owner_name" text NOT NULL,
  "email" text NOT NULL,
  "domain" text DEFAULT '' NOT NULL,
  "plan" text DEFAULT '' NOT NULL,
  "paused" boolean DEFAULT false NOT NULL,
  "license_hash" text NOT NULL,
  "license_hint" text DEFAULT '' NOT NULL,
  "due_date" text NOT NULL,
  "grace_days" integer DEFAULT 5 NOT NULL,
  "brand_color" text DEFAULT '#0d5bff' NOT NULL,
  "notes" text DEFAULT '' NOT NULL,
  "last_seen_at" timestamp,
  "last_version" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "reseller_license_hash_uq" ON "reseller_license" ("license_hash");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reseller_license_payment" (
  "id" text PRIMARY KEY NOT NULL,
  "license_id" text NOT NULL REFERENCES "reseller_license"("id") ON DELETE CASCADE,
  "amount_cents" integer NOT NULL,
  "method" text NOT NULL,
  "note" text DEFAULT '' NOT NULL,
  "paid_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reseller_license_payment_idx" ON "reseller_license_payment" ("license_id", "paid_at");
