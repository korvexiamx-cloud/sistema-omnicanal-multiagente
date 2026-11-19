# Reservar lugares (salones, salones, salas…)

Además de agendar **personas**, el CRM puede reservar el **lugar** mismo: una
salón de pádel, un salón de eventos, una sala de juntas. Sin ninguna persona
de por medio.

## Cómo se activa

Ajustes → Agenda → Ubicaciones → «Detalles del lugar» → marca **«Se reserva este
lugar directamente»** y configura:

- **Duraciones** que se pueden reservar (30 min, 1 h, 1 h 30, 2 h…).
- **Cada cuánto puede empezar** una reserva (a la hora en punto, cada 30 min…).
- **Tarifa por hora** (el total de cada reserva es tarifa × duración).
- El **horario de apertura** del lugar (el mismo campo de siempre).

## Cómo funciona

- Cada lugar tiene su propio calendario: una reserva ocupa **ese lugar** y no se
  empalma con otra del mismo lugar, pero **no** ocupa a las personas ni a otros
  lugares. Las citas de personas tampoco ocupan el lugar (en una sucursal
  atienden varios a la vez).
- Un **bloqueo de un lugar** (mantenimiento, evento privado) lo cierra solo a él;
  un bloqueo general cierra todo el negocio.
- **Agente de IA**: `offer_slots` acepta `location` (nombre exacto) y `minutes`.
  Si falta el lugar o la duración, el sistema pregunta con la lista real. Los
  horarios y el total los calcula el motor; el modelo no inventa tarifas.
- **Citas**: se ve el lugar en el calendario y en la lista, se filtra por lugar y
  se puede reservar o cerrar a mano («Reservar un lugar»).
- **Google Calendar**: las reservas se reflejan en el calendario del lugar y lo
  ocupado ahí cierra el lugar (sincronización de Google Calendar por lugar).
- Anti doble-booking: el índice único de `booking` incluye el lugar.
