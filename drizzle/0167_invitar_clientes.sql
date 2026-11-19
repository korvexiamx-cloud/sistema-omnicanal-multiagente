-- Agenda: «invitar al cliente» por Google Calendar. Con esto encendido, la cita se espeja en el Google Calendar de quien atiende con el correo del cliente como invitado (Google le manda la invitación y le actualiza o cancela el evento solo). Apagado por defecto: nada cambia para nadie.
-- Idempotente. Reversa manual: ALTER TABLE "calendar_settings" DROP COLUMN "invite_clients";
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "invite_clients" boolean DEFAULT false NOT NULL;
-- Alarmas del evento «Agregar a mi calendario» (minutos antes de la cita, hasta 3). NULL = las de siempre (1 día y 30 min antes).
-- Reversa manual: ALTER TABLE "calendar_settings" DROP COLUMN "calendar_alarms";
ALTER TABLE "calendar_settings" ADD COLUMN IF NOT EXISTS "calendar_alarms" jsonb;
