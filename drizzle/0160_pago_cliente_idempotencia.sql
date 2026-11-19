-- Llave de idempotencia de "Marcar como pagado" (POST /api/admin/clients/[id]/mark-paid).
-- Aditiva y re-ejecutable: la columna es opcional y el índice único es PARCIAL
-- (solo filas con reference), así que los pagos existentes no se tocan.
ALTER TABLE "client_payment" ADD COLUMN IF NOT EXISTS "reference" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "client_payment_org_reference_uq" ON "client_payment" USING btree ("organization_id","reference") WHERE "reference" is not null;
