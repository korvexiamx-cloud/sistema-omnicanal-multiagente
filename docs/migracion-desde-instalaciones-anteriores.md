# Migrar una instalación anterior a esta versión neutral

Las instalaciones creadas **antes** de la versión neutral guardan el valor `korvex` en tres columnas. Esta versión
usa `operator`. Una instalación nueva no necesita nada de esto.

Haz un respaldo de la base y corre, en este orden (las restricciones CHECK se recrean para aceptar el valor nuevo):

```sql
BEGIN;
ALTER TABLE "organization" DROP CONSTRAINT IF EXISTS "organization_ai_source_chk";
ALTER TABLE "organization" DROP CONSTRAINT IF EXISTS "organization_voice_source_chk";

UPDATE "organization" SET "ai_source" = 'operator' WHERE "ai_source" = 'korvex';
UPDATE "organization" SET "voice_source" = 'operator' WHERE "voice_source" = 'korvex';
UPDATE "ai_credentials" SET "provided_by" = 'operator' WHERE "provided_by" = 'korvex';
ALTER TABLE "ai_credentials" ALTER COLUMN "provided_by" SET DEFAULT 'operator';

ALTER TABLE "organization" ADD CONSTRAINT "organization_ai_source_chk"
  CHECK ("ai_source" IS NULL OR "ai_source" IN ('pendiente', 'own', 'operator'));
ALTER TABLE "organization" ADD CONSTRAINT "organization_voice_source_chk"
  CHECK ("voice_source" IS NULL OR "voice_source" IN ('pendiente', 'own', 'operator'));
COMMIT;
```

Otros cambios de nombre que debes conocer:

- Cabeceras de los webhooks salientes: `X-Korvex-*` → `X-Webhook-*` (avisa a quien reciba tus webhooks).
- Formato de archivo de agente: `KORVEX-AGENTE v1` → `AGENT-BUNDLE v1`.
- Cookie de tema y claves de `localStorage`: se reinician una vez (el usuario vuelve a elegir tema).
- Marca, dominios y contacto del operador: ahora salen de las variables `OPERATOR_*` (ver `.env.example`).
