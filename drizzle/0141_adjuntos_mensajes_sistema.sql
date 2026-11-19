-- Adjuntos de los mensajes fijos DEL SISTEMA (despedida, confirmar cancelación, reagendar, link de pago):
-- agent_profile.fixed_attachments, objeto JSON {id del mensaje: [adjuntos]}. Columna nueva y nullable: nada cambia
-- para quien no la use (los mensajes fijos propios siguen guardando los suyos dentro de custom_messages).
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN fixed_attachments;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "fixed_attachments" jsonb;
