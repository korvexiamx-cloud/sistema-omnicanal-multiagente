-- Un bloqueo puede empezar a la misma hora que una cita de esa persona: el índice anti doble-reserva ahora distingue el tipo (cita/bloqueo). Dos citas, o dos bloqueos, a la misma hora siguen siendo imposibles. Idempotente.
-- Reversa manual: DROP INDEX "booking_org_active_slot_uq"; y recrearlo sin "kind" (ver 0097).
DROP INDEX IF EXISTS "booking_org_active_slot_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "booking_org_active_slot_uq" ON "booking" USING btree ("organization_id", "kind", coalesce("professional_id", ''), coalesce("location_id", ''), "scheduled_at") WHERE "status" in ('agendada','realizada') and "is_test" = false;
