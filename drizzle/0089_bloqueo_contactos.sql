-- Reversible:
--   UPDATE role_definition SET capabilities = capabilities - 'contacts_block';
--   DROP TABLE contact_block_event;
--   ALTER TABLE contact DROP COLUMN blocked_at, DROP COLUMN blocked_reason, DROP COLUMN blocked_note, DROP COLUMN blocked_by_user_id, DROP COLUMN blocked_by_name;
CREATE TABLE IF NOT EXISTS "contact_block_event" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"action" text NOT NULL,
	"reason" text,
	"note" text,
	"actor_user_id" text,
	"actor_name" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "blocked_at" timestamp;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "blocked_reason" text;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "blocked_note" text;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "blocked_by_user_id" text;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "blocked_by_name" text;--> statement-breakpoint
ALTER TABLE "contact_block_event" ADD CONSTRAINT "contact_block_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_block_event" ADD CONSTRAINT "contact_block_event_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_block_event_contact_idx" ON "contact_block_event" USING btree ("contact_id","created_at");--> statement-breakpoint
-- Los Manager de organizaciones que ya existen reciben la capacidad nueva (re-ejecutable).
UPDATE "role_definition" SET "capabilities" = "capabilities" || '["contacts_block"]'::jsonb WHERE "key" = 'manager' AND "builtin" = true AND NOT ("capabilities" ? 'contacts_block');
