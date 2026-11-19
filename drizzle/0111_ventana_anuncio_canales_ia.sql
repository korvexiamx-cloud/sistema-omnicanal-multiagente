-- Ventana gratis de 72 h de un anuncio Click-to-WhatsApp (conversation.ad_window_until) y canales donde la IA NO responde
-- (agent_profile.ai_disabled_channels). Columnas nuevas y con default: nada cambia para quien no las use.
-- Reversa manual: ALTER TABLE conversation DROP COLUMN ad_window_until; ALTER TABLE agent_profile DROP COLUMN ai_disabled_channels;
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "ad_window_until" timestamp;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "ai_disabled_channels" jsonb DEFAULT '[]'::jsonb NOT NULL;
