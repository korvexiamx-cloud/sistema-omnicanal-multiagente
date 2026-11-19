-- Chat web: widget embebible en la página del negocio. Una fila por organización. Idempotente.
-- Reversa manual: DROP TABLE "webchat_settings".
CREATE TABLE IF NOT EXISTS "webchat_settings" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "site_key" text NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "title" text DEFAULT 'Chatea con nosotros' NOT NULL,
  "welcome" text DEFAULT '¡Hola! ¿En qué te podemos ayudar?' NOT NULL,
  "color" text DEFAULT '#0d5bff' NOT NULL,
  "position" text DEFAULT 'right' NOT NULL,
  "ask_name" boolean DEFAULT false NOT NULL,
  "allowed_origins" text DEFAULT '' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "webchat_settings_org_uq" ON "webchat_settings" ("organization_id");
CREATE UNIQUE INDEX IF NOT EXISTS "webchat_settings_site_key_uq" ON "webchat_settings" ("site_key");
