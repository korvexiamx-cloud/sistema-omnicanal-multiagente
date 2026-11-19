-- Macros (secuencias de acciones que una persona lanza a mano desde la Bandeja) y Flujos (automatizaciones por
-- evento o por tiempo), con su historial de corridas. Todo vive por organización.
-- Reversa manual: DROP TABLE "automation_run"; DROP TABLE "automation_flow"; DROP TABLE "automation_macro";
CREATE TABLE IF NOT EXISTS "automation_macro" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "steps" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "position" integer NOT NULL DEFAULT 0,
  "created_by_user_id" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "automation_macro_org_idx" ON "automation_macro" ("organization_id", "position");

CREATE TABLE IF NOT EXISTS "automation_flow" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT false,
  "trigger" jsonb NOT NULL,
  "conditions" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "steps" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "frequency" text NOT NULL DEFAULT 'always',
  "last_run_at" timestamp,
  "run_count" integer NOT NULL DEFAULT 0,
  "created_by_user_id" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "automation_flow_org_idx" ON "automation_flow" ("organization_id", "enabled");

CREATE TABLE IF NOT EXISTS "automation_run" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "flow_id" text REFERENCES "automation_flow"("id") ON DELETE CASCADE,
  "macro_id" text REFERENCES "automation_macro"("id") ON DELETE SET NULL,
  "name" text NOT NULL,
  "event" text,
  "conversation_id" text,
  "contact_id" text,
  "actor_user_id" text,
  "status" text NOT NULL,
  "step_index" integer NOT NULL DEFAULT 0,
  "resume_at" timestamp,
  "error" text,
  "steps" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "log" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "started_at" timestamp NOT NULL DEFAULT now(),
  "finished_at" timestamp
);
CREATE INDEX IF NOT EXISTS "automation_run_flow_idx" ON "automation_run" ("flow_id", "started_at");
CREATE INDEX IF NOT EXISTS "automation_run_contact_idx" ON "automation_run" ("organization_id", "contact_id", "flow_id");
CREATE INDEX IF NOT EXISTS "automation_run_waiting_idx" ON "automation_run" ("resume_at") WHERE "status" = 'waiting';
