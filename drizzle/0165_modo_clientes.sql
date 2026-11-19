-- Modo clientes: configuración por agente de lo que el agente puede darle a un CLIENTE (contacto ya registrado como tal) y cómo se le reconoce (agent_profile.client_config). Columna nueva y nullable: NULL = apagado, nada cambia para nadie.
-- Idempotente. Reversa manual: ALTER TABLE "agent_profile" DROP COLUMN "client_config";
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "client_config" jsonb;
