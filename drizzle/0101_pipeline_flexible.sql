-- Pipeline flexible: el avance automático "primera etapa → segunda" (cuando el cliente ya conversa) pasa a ser
-- opcional por organización. Default true = el comportamiento de siempre; nada cambia hasta que el negocio lo apague.
-- Reversa manual: ALTER TABLE "organization" DROP COLUMN "auto_advance_stage";
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "auto_advance_stage" boolean DEFAULT true NOT NULL;
