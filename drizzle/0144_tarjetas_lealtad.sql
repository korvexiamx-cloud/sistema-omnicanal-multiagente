-- Tarjetas de cliente frecuente: programa (diseño y reglas por negocio), tarjeta por contacto e historial.
-- Tablas nuevas y vacías: ningún negocio existente cambia de comportamiento.
CREATE TABLE IF NOT EXISTS "loyalty_program" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"design" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loyalty_program_org_idx" ON "loyalty_program" ("organization_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "loyalty_card" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"program_id" text NOT NULL REFERENCES "loyalty_program"("id") ON DELETE cascade,
	"contact_id" text NOT NULL REFERENCES "contact"("id") ON DELETE cascade,
	"token" text NOT NULL,
	"stamps" integer DEFAULT 0 NOT NULL,
	"redeemed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cycles" integer DEFAULT 0 NOT NULL,
	"last_stamp_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_card_token_uidx" ON "loyalty_card" ("token");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_card_program_contact_uidx" ON "loyalty_card" ("program_id","contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loyalty_card_org_idx" ON "loyalty_card" ("organization_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "loyalty_event" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"card_id" text NOT NULL REFERENCES "loyalty_card"("id") ON DELETE cascade,
	"kind" text NOT NULL,
	"amount" integer DEFAULT 0 NOT NULL,
	"slot" integer,
	"note" text,
	"actor_user_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loyalty_event_card_idx" ON "loyalty_event" ("card_id","created_at");
