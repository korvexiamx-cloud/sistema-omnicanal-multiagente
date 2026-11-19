-- UNA consulta «Ayúdame» abierta por conversación, garantizada por la base: dos turnos simultáneos ya no la duplican.
-- Primero se cierran los duplicados que pudieran existir (se conserva la más reciente) para que el índice se pueda crear.
UPDATE "agent_consultation" c SET "status" = 'closed', "answered_at" = now()
WHERE c."status" = 'open' AND EXISTS (
  SELECT 1 FROM "agent_consultation" n
  WHERE n."conversation_id" = c."conversation_id" AND n."status" = 'open'
    AND (n."created_at" > c."created_at" OR (n."created_at" = c."created_at" AND n."id" > c."id"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "agent_consultation_open_uq" ON "agent_consultation" ("conversation_id") WHERE "status" = 'open';
