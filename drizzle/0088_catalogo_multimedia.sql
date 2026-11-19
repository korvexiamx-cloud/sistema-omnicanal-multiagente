-- Reversible: DROP TABLE catalog_item_media (las columnas y archivos originales quedan intactos).
CREATE TABLE "catalog_item_media" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"catalog_item_id" text NOT NULL,
	"kind" text NOT NULL,
	"mime" text NOT NULL,
	"asset_id" text NOT NULL,
	"source" text DEFAULT 'upload' NOT NULL,
	"source_url" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_item_media" ADD CONSTRAINT "catalog_item_media_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_item_media" ADD CONSTRAINT "catalog_item_media_catalog_item_id_catalog_item_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_item_media_item_idx" ON "catalog_item_media" USING btree ("catalog_item_id","position");--> statement-breakpoint
-- Los artículos que ya tienen foto o video los conservan: una fila por archivo, apuntando al
-- archivo que ya existe en el volumen (`catalog-<id>` y `catalog-<id>-video`). Aditivo y
-- re-ejecutable (ON CONFLICT); NO modifica `catalog_item` ni borra nada. Para revertir basta
-- con `DROP TABLE catalog_item_media`: las columnas y los archivos originales siguen intactos.
INSERT INTO "catalog_item_media" ("id", "organization_id", "catalog_item_id", "kind", "mime", "asset_id", "source", "position")
SELECT 'cmed_' || substr(md5(ci."id" || ':image'), 1, 20), ci."organization_id", ci."id", 'image', ci."image_mime", 'catalog-' || ci."id", 'upload', 0
FROM "catalog_item" ci WHERE ci."image_mime" IS NOT NULL
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
INSERT INTO "catalog_item_media" ("id", "organization_id", "catalog_item_id", "kind", "mime", "asset_id", "source", "position")
SELECT 'cmed_' || substr(md5(ci."id" || ':video'), 1, 20), ci."organization_id", ci."id", 'video', ci."video_mime", 'catalog-' || ci."id" || '-video', 'upload',
       CASE WHEN ci."image_mime" IS NOT NULL THEN 1 ELSE 0 END
FROM "catalog_item" ci WHERE ci."video_mime" IS NOT NULL
ON CONFLICT ("id") DO NOTHING;
