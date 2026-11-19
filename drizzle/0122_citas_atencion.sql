-- Seguimiento de citas por resolver (todo OPCIONAL y APAGADO por defecto): resolver una cita pasada registrando la venta,
-- resaltar en amarillo las pendientes y un LED rojo en el menú cuando hay una cita en curso o por resolver.
-- Reversa manual: ALTER TABLE calendar_settings DROP COLUMN close_flow_enabled, DROP COLUMN pending_highlight_enabled,
--   DROP COLUMN attention_led_enabled;
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "close_flow_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "pending_highlight_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "attention_led_enabled" boolean DEFAULT false NOT NULL;
