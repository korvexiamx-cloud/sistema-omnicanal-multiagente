-- Horario extra: franjas puntuales (por fecha) en que una persona, un lugar o todo el negocio atiende fuera del horario semanal.
-- Reversa manual: DROP TABLE "agenda_extra_hours";
CREATE TABLE IF NOT EXISTS "agenda_extra_hours" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "professional_id" text REFERENCES "agenda_professional"("id") ON DELETE CASCADE,
  "location_id" text REFERENCES "agenda_location"("id") ON DELETE CASCADE,
  "day" text NOT NULL,
  "start_time" text NOT NULL,
  "end_time" text NOT NULL,
  "notes" text,
  "created_by_user_id" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agenda_extra_hours_org_day_idx" ON "agenda_extra_hours" ("organization_id","day");
