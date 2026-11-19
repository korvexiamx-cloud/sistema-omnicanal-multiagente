-- Reglas de agenda por persona (Perfil → Agenda y horario): descanso entre citas, aviso mínimo y hasta cuándo se puede agendar.
-- Columnas nuevas y nulas: NULL = usa la regla del negocio (Negocio → Agenda).
-- Reversa manual: ALTER TABLE agenda_professional DROP COLUMN buffer_minutes, DROP COLUMN min_notice_minutes, DROP COLUMN max_days_ahead;
ALTER TABLE "agenda_professional" ADD COLUMN IF NOT EXISTS "buffer_minutes" integer;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN IF NOT EXISTS "min_notice_minutes" integer;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN IF NOT EXISTS "max_days_ahead" integer;
