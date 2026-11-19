-- «Se agenda con cita» en cada artículo del Catálogo. Columna nueva con default false.
-- Reversa manual: ALTER TABLE catalog_item DROP COLUMN bookable;
ALTER TABLE "catalog_item" ADD COLUMN IF NOT EXISTS "bookable" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Los artículos que ya tenían un servicio de agenda activo quedan prendidos: nada cambia para quien ya lo usaba.
UPDATE "catalog_item" ci SET "bookable" = true
WHERE EXISTS (SELECT 1 FROM "agenda_service" s WHERE s."catalog_item_id" = ci."id" AND s."active" = true);
