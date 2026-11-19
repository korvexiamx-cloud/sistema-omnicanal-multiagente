-- Columnas heredadas de un proveedor externo ya retirado (sin uso desde 0145). Idempotente.
-- Reversa manual: ninguna (siempre estaban vacías para conexiones directas de Meta).
DROP INDEX IF EXISTS "instagram_credentials_account_ref_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "messenger_credentials_account_ref_idx";--> statement-breakpoint
ALTER TABLE "instagram_credentials" DROP COLUMN IF EXISTS "account_ref";--> statement-breakpoint
ALTER TABLE "instagram_credentials" DROP COLUMN IF EXISTS "webhook_secret";--> statement-breakpoint
ALTER TABLE "messenger_credentials" DROP COLUMN IF EXISTS "account_ref";--> statement-breakpoint
ALTER TABLE "messenger_credentials" DROP COLUMN IF EXISTS "webhook_secret";
