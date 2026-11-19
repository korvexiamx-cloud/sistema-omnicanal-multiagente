-- Publicaciones en redes (Facebook/Instagram) desde el CRM. Tablas nuevas y vacías: no cambia nada existente.
-- Reversa manual: DROP TABLE publication_target; DROP TABLE publication;
CREATE TABLE IF NOT EXISTS "publication" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_by_user_id" text,
	"text" text DEFAULT '' NOT NULL,
	"media_asset_id" text,
	"media_kind" text DEFAULT 'none' NOT NULL,
	"status" text NOT NULL,
	"scheduled_at" timestamp,
	"published_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "publication_target" (
	"id" text PRIMARY KEY NOT NULL,
	"publication_id" text NOT NULL,
	"destination" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"platform_post_id" text,
	"permalink" text,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "publication" ADD CONSTRAINT "publication_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "publication_target" ADD CONSTRAINT "publication_target_publication_id_publication_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publication"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "publication_org_idx" ON "publication" USING btree ("organization_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "publication_due_idx" ON "publication" USING btree ("status","scheduled_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "publication_target_dest_uq" ON "publication_target" USING btree ("publication_id","destination");
