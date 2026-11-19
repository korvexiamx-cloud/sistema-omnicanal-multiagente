-- Retira los módulos que quedaron SIN forma de configurarse en la interfaz:
--   · Atribución de anuncios y reporte a la Conversions API de Meta (016):
--     ad_attribution, conversion_event, capi_settings.
--   · Conectores de reunión Zoom y Google Meet (015): zoom_credentials,
--     google_credentials.
-- NO toca booking (external_ref / meeting_link / connector se conservan: las
-- citas con reunión de Zoom/Meet siguen mostrando su enlace) ni
-- agenda_google_link (espejo de Google Calendar por persona/ubicación, vivo).
-- Re-ejecutable: IF EXISTS en todo; el UPDATE solo mueve filas que aún dicen
-- zoom/google.
-- conversion_event va primero: tiene clave foránea a ad_attribution.
DROP TABLE IF EXISTS "conversion_event";--> statement-breakpoint
DROP TABLE IF EXISTS "capi_settings";--> statement-breakpoint
DROP TABLE IF EXISTS "ad_attribution";--> statement-breakpoint
DROP TABLE IF EXISTS "zoom_credentials";--> statement-breakpoint
DROP TABLE IF EXISTS "google_credentials";--> statement-breakpoint
UPDATE "calendar_settings" SET "connector" = 'enlace-fijo' WHERE "connector" IN ('zoom', 'google');
