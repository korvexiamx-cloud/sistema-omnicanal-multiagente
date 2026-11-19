-- 022 Perfil profesional completo. Solo AGREGA columnas nulas (o con default):
-- nada de lo existente (especialidad, descripción, foto) se toca ni se mueve.
-- Reversa manual: ALTER TABLE agenda_professional DROP COLUMN public_name, title,
-- years_experience, credentials, bio_long, languages, links, service_item_ids,
-- gallery, hidden_fields, show_to_clients; ALTER TABLE organization DROP COLUMN pro_profile_config;
ALTER TABLE "agenda_professional" ADD COLUMN "public_name" text;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "years_experience" integer;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "credentials" text;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "bio_long" text;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "languages" jsonb;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "links" jsonb;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "service_item_ids" jsonb;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "gallery" jsonb;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "hidden_fields" jsonb;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "show_to_clients" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "pro_profile_config" jsonb;