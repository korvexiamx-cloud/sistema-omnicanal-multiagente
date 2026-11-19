-- Reserva pública en línea: un enlace secreto por negocio para que el cliente agende solo, sin sesión.
-- APAGADA de fábrica (enabled = false). Idempotente. Reversa manual: DROP TABLE "public_booking_link";
CREATE TABLE IF NOT EXISTS "public_booking_link" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "link_key" text NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "title" text DEFAULT 'Agenda tu cita' NOT NULL,
  "intro" text DEFAULT '' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "public_booking_link_org_uq" ON "public_booking_link" ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "public_booking_link_key_uq" ON "public_booking_link" ("link_key");
