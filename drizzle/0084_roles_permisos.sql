-- 024 Roles y permisos configurables. Solo agrega una tabla y una columna nula:
-- los miembros actuales no cambian (role_id NULL = su rol de siempre).
-- Reversa manual: ALTER TABLE member DROP COLUMN role_id; DROP TABLE role_definition;
CREATE TABLE "role_definition" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"builtin" boolean DEFAULT false NOT NULL,
	"capabilities" jsonb NOT NULL,
	"pages" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "role_id" text;--> statement-breakpoint
ALTER TABLE "role_definition" ADD CONSTRAINT "role_definition_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "role_definition_org_key_uq" ON "role_definition" USING btree ("organization_id","key");