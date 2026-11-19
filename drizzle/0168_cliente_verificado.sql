-- Modo clientes: verificación por ID POR CONVERSACIÓN (quién dio su ID, cuándo, intentos fallidos y bloqueo temporal). Columna nueva y nullable: NULL = sin verificar, nada cambia para nadie.
-- Idempotente. Reversa manual: ALTER TABLE "conversation" DROP COLUMN "client_verification";
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "client_verification" jsonb;
