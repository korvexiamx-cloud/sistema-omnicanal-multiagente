-- Etapa del equipo (modo staff): pipeline_stage.is_staff. Columna nueva con default false: nada cambia para quien no la use.
-- Reversa manual: ALTER TABLE pipeline_stage DROP COLUMN is_staff;
ALTER TABLE "pipeline_stage" ADD COLUMN IF NOT EXISTS "is_staff" boolean DEFAULT false NOT NULL;
