-- Reversible: DROP TABLE report_entry; DROP TABLE report_template;
--   y quitar 'reports_fill'/'reports_templates' (capacidades) y 'informes' (página) de role_definition.
CREATE TABLE IF NOT EXISTS "report_template" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"fields" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "report_entry" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"number" integer NOT NULL,
	"template_id" text,
	"template_name" text NOT NULL,
	"fields" jsonb NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"title" text,
	"contact_id" text,
	"status" text DEFAULT 'borrador' NOT NULL,
	"author_user_id" text,
	"author_name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "report_template" ADD CONSTRAINT "report_template_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_template" ADD CONSTRAINT "report_template_created_by_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_entry" ADD CONSTRAINT "report_entry_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_entry" ADD CONSTRAINT "report_entry_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."report_template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_entry" ADD CONSTRAINT "report_entry_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_entry" ADD CONSTRAINT "report_entry_author_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_template_org_idx" ON "report_template" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "report_entry_org_number_uq" ON "report_entry" USING btree ("organization_id","number");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_entry_org_contact_idx" ON "report_entry" USING btree ("organization_id","contact_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_entry_org_created_idx" ON "report_entry" USING btree ("organization_id","created_at");--> statement-breakpoint
-- Permisos para los roles base que ya están sembrados (los nuevos nacen con ellos en permissions.ts).
UPDATE "role_definition" SET "capabilities" = "capabilities" || '["reports_fill"]'::jsonb WHERE "key" IN ('manager','support','sales','member') AND "builtin" = true AND NOT ("capabilities" ? 'reports_fill');--> statement-breakpoint
UPDATE "role_definition" SET "capabilities" = "capabilities" || '["reports_templates"]'::jsonb WHERE "key" = 'manager' AND "builtin" = true AND NOT ("capabilities" ? 'reports_templates');--> statement-breakpoint
UPDATE "role_definition" SET "pages" = "pages" || '["informes"]'::jsonb WHERE "key" IN ('manager','support','sales','user','member') AND "builtin" = true AND NOT ("pages" ? 'informes');
