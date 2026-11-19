-- Reversible: DROP INDEX IF EXISTS "message_conv_created_idx";
CREATE INDEX IF NOT EXISTS "message_conv_created_idx" ON "message" USING btree ("conversation_id","created_at" DESC NULLS LAST);