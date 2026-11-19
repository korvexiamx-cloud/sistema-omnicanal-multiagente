-- Mensajes fijos de fabrica que el negocio quito de la lista (despedida, link de pago). Columna nueva y nullable:
-- NULL = ninguno quitado, todo sigue como siempre.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN hidden_fixed;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "hidden_fixed" jsonb;
