-- Las llaves de IA y de Fish las pone siempre el operador: todo lo existente pasa a provided_by = 'operator' (solo había cuentas de prueba).
-- Reversa manual: ALTER TABLE ai_credentials ALTER COLUMN provided_by SET DEFAULT 'client';
UPDATE "ai_credentials" SET "provided_by" = 'operator' WHERE "provided_by" <> 'operator';
ALTER TABLE "ai_credentials" ALTER COLUMN "provided_by" SET DEFAULT 'operator';
