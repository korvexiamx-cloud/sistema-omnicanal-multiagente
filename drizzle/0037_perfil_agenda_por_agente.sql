ALTER TABLE "agenda_professional" ADD COLUMN "specialty" text;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "bio" text;--> statement-breakpoint
ALTER TABLE "agenda_professional" ADD COLUMN "photo_url" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "assign_mode" text DEFAULT 'turnos' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "booking_assign_mode" text DEFAULT 'menos_citas_dia' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "agenda_professional_org_user_uq" ON "agenda_professional" USING btree ("organization_id","user_id");--> statement-breakpoint
INSERT INTO "agenda_professional" ("id", "organization_id", "name", "user_id", "active", "created_at")
SELECT 'apro_' || substr(md5(m."id" || random()::text), 1, 21), m."organization_id", u."name", m."user_id", true, now()
FROM "member" m JOIN "user" u ON u."id" = m."user_id"
WHERE NOT EXISTS (
  SELECT 1 FROM "agenda_professional" p WHERE p."organization_id" = m."organization_id" AND p."user_id" = m."user_id"
)
ON CONFLICT DO NOTHING;
