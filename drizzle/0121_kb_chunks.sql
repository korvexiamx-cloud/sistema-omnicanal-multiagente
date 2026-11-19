-- Búsqueda por código en las fuentes (PDF, CSV, páginas web, NocoDB cargado): cada documento se parte en fragmentos y el
-- agente recibe solo los relevantes a la pregunta, en vez del documento completo. `tsv` se calcula solo a partir de
-- `search_text` (minúsculas y sin acentos) con la configuración en español, e `kb_chunk_tsv_idx` (GIN) hace rápida la consulta.
-- `kb_entry.chunked_at` marca qué entradas ya están troceadas (las anteriores se trocean la primera vez que hacen falta).
-- Reversa manual: DROP TABLE kb_chunk; ALTER TABLE kb_entry DROP COLUMN chunked_at;
ALTER TABLE "kb_entry" ADD COLUMN IF NOT EXISTS "chunked_at" timestamp;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kb_chunk" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"kb_entry_id" text NOT NULL,
	"position" integer NOT NULL,
	"content" text NOT NULL,
	"search_text" text NOT NULL,
	"tsv" tsvector GENERATED ALWAYS AS (to_tsvector('spanish', "search_text")) STORED
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "kb_chunk" ADD CONSTRAINT "kb_chunk_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "kb_chunk" ADD CONSTRAINT "kb_chunk_kb_entry_id_kb_entry_id_fk" FOREIGN KEY ("kb_entry_id") REFERENCES "public"."kb_entry"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_chunk_tsv_idx" ON "kb_chunk" USING gin ("tsv");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_chunk_entry_idx" ON "kb_chunk" USING btree ("kb_entry_id", "position");
