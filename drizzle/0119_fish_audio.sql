-- Fish Audio como proveedor de la voz del agente (alternativa a OpenAI). Solo columnas/tabla nuevas con valor de fábrica:
-- todo negocio sigue con OpenAI hasta que elija otra cosa.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN tts_provider, DROP COLUMN fish_voice_id, DROP COLUMN fish_model;
--   DROP TABLE fish_credentials;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "tts_provider" text DEFAULT 'openai' NOT NULL;
--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "fish_voice_id" text;
--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "fish_model" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "fish_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"api_key_cipher" text NOT NULL,
	"api_key_iv" text NOT NULL,
	"api_key_tag" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "fish_credentials" ADD CONSTRAINT "fish_credentials_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fish_credentials_org_uq" ON "fish_credentials" USING btree ("organization_id");
