-- Varios agentes de IA por negocio. Hasta hoy había UNO por organización (índice único); ahora hay uno PRINCIPAL
-- (el de siempre) y los extra que el operador autorice con `organization.max_agents` (por defecto 1, nunca menos).
-- Cada canal tiene UN agente (`agent_channel`); un agente puede atender varios canales. Un canal sin fila usa el principal.
-- Reversa manual: DROP TABLE "agent_channel"; borrar los agentes extra; CREATE UNIQUE INDEX "agent_profile_org_uq"
--   ON "agent_profile" ("organization_id"); DROP INDEX "agent_profile_org_primary_uq"; ALTER TABLE "agent_profile"
--   DROP COLUMN "is_primary"; ALTER TABLE "organization" DROP COLUMN "max_agents";
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "is_primary" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Hoy hay UN agente por negocio: ese es el principal.
UPDATE "agent_profile" SET "is_primary" = true WHERE "is_primary" = false;
--> statement-breakpoint
DROP INDEX IF EXISTS "agent_profile_org_uq";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_profile_org_idx" ON "agent_profile" ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "agent_profile_org_primary_uq" ON "agent_profile" ("organization_id") WHERE "is_primary";
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "max_agents" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "organization" ADD CONSTRAINT "organization_max_agents_min" CHECK ("max_agents" >= 1);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "agent_channel" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "channel" text NOT NULL,
  "agent_profile_id" text NOT NULL REFERENCES "agent_profile"("id") ON DELETE CASCADE,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "agent_channel_org_channel_uq" ON "agent_channel" ("organization_id", "channel");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_channel_agent_idx" ON "agent_channel" ("agent_profile_id");
