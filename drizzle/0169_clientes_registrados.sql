-- Modo clientes: registro de clientes con su ID por canal (Telegram, Messenger, Instagram, teléfono) para reconocerlos solos, como el equipo en Modo staff. Tabla nueva: nada cambia para nadie. Se quita la verificación por ID escrito en el chat (0168), que no llegó a usarse.
-- Idempotente. Reversa manual: DROP TABLE "agent_client";
CREATE TABLE IF NOT EXISTS "agent_client" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "telegram_id" text,
  "messenger_id" text,
  "instagram_id" text,
  "phone" text,
  "notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "agent_client_org_idx" ON "agent_client" ("organization_id");
ALTER TABLE "conversation" DROP COLUMN IF EXISTS "client_verification";
