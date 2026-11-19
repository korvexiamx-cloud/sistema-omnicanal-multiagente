-- «La IA propone» ya no es una opción de reparto de citas: lo decide el sistema con la regla elegida.
-- Quien lo tenía queda con el reparto de siempre (menos citas ese día).
UPDATE "organization" SET "booking_assign_mode" = 'menos_citas_dia' WHERE "booking_assign_mode" = 'agente';
