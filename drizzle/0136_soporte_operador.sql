-- Chat «Soporte el operador»: un hilo por negocio entre su gente y el equipo del operador.
-- Reversa manual: DROP TABLE "support_message";
CREATE TABLE IF NOT EXISTS "support_message" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "sender" text NOT NULL,
  "sender_user_id" text,
  "sender_name" text NOT NULL,
  "text" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "client_read_at" timestamp,
  "staff_read_at" timestamp
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_message_org_created_idx" ON "support_message" ("organization_id","created_at");
