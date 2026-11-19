# E2E — Motor de agenda universal (015)

Guion de comportamiento observable. Automatizado en la sección `015` de
`scripts/e2e-selftest.mjs`: con la app viva y los mocks encendidos,
`pnpm test:e2e` lo conduce y sale distinto de cero si algo falla.

**Preparación**: app en `localhost` con `WA_MOCK_ENABLED=true`,
`META_GRAPH_BASE_URL` → wa-mock, `BOT_API_KEY` y la BD migrada. La bandera `AGENDA` decide qué mitad
del guion corre: ambas se ejercitan en la matriz de CI.

---

## US1 — La instancia decide si la agenda existe

Con `AGENDA` ausente:

1. `GET /api/calendar/settings`, `/api/calendar/availability` y `/api/bookings`
   responden **404**.
2. `GET /api/bot/availability` responde **404** — antes incluso de mirar la
   llave: el endpoint no existe aquí.
3. La pantalla `/bookings` responde 404 y la navegación no la menciona.

Con `AGENDA=on`, las mismas rutas responden con normalidad.

## US2 — El negocio define cuándo atiende

1. Una instancia recién encendida devuelve **defaults usables** (cita de 30
   min, conector `enlace-fijo`) con 200, no un 404.
2. Se guarda un horario y una sala fija; la disponibilidad devuelve huecos.
3. Cada hueco trae el **día en palabras** además de la hora — la etiqueta corta
   ya agendó una cita el día equivocado en producción.
4. Una zona horaria inventada se rechaza con **422** en vez de guardarse y
   romper el motor después.

## US3 — Las dos garantías

1. **Solo se reserva lo que se ofreció**: un instante libre y válido, pero
   nunca ofrecido a esa conversación, se rechaza con `409 slot_not_offered` y
   la respuesta trae lo que sí se ofreció.
2. **Camino feliz**: reservar un hueco ofrecido responde **201 Created** (no
   200), con etiqueta y enlace; el hueco desaparece de la disponibilidad y la
   cita aparece en Citas marcada como agendada por la IA.
3. **La carrera**: un segundo intento sobre el mismo instante responde `409`
   con el sobre **anidado** y `slots` como **hermano**; en la base queda **una
   sola cita activa** en ese instante.
4. Las alternativas del `409` ya son la oferta vigente: reservar una de ellas
   responde 201 de inmediato.
5. **Reprogramar** por la superficie del bot responde **200**, no 201.

## US4 — El operador

1. Cancelar dos veces no falla (idempotente).
2. Reintentar el enlace de una cita que ya lo tiene responde 422.

## Sandbox del Laboratorio

1. Una conversación de prueba **puede** agendar (201) y la cita queda marcada
   como de prueba.
2. Ningún conector se llama por una cita de prueba (crear, reprogramar y
   cancelar): lo afirma `tests/unit/agenda-sandbox.test.ts`.

## Una sola cita activa por contacto

Cubierto por `tests/unit/booking-race.test.ts` (camino del agente y del operador) y por el guion manual:

1. Un contacto con una cita agendada hoy o a futuro **no puede agendar otra**: el motor responde `already_booked`
   (409) con la fecha de la que ya tiene y no crea nada. Vale igual para el agente de IA y para «Nueva cita» del
   calendario (es el mismo `createSessionBooking`).
2. El agente le dice cuál es su cita y que puede moverla o cancelarla (reschedule_booking / cancel_booking).
3. Cuando esa cita pasa, se cancela o se marca no-show, puede agendar de nuevo; el historial de servicios guarda todas.
4. Las citas de prueba del Laboratorio solo se comparan con otras de prueba.

## Varias personas en una cita

Cubierto por `tests/unit/booking-party.test.ts` y `tests/unit/agenda-party.test.ts`:

1. «Nueva cita» trae **Personas** (1 por defecto) y, si son más de una, sus nombres. Quien agenda sigue siendo el
   contacto; los acompañantes son texto, no contactos.
2. Cada servicio decide qué cambia (Ajustes → Agenda → Servicios → «Si van varias personas»): **minutos extra por
   persona** (0 = no alarga) y **cobrar por persona** (apagado = precio fijo). De fábrica nada cambia.
   Ejemplo: servicio de $200 y 1 h con 60 min extra y cobro por persona → 2 personas = 2 h y $400.
3. El hueco se valida con la duración TOTAL (si no cabe, no se ofrece ni se agenda). Reprogramar conserva esa duración.
4. El agente pone `people` en offer_slots solo si el cliente dijo que van varias; la oferta guarda para cuántas se
   calculó y book_slot usa ese número. Los horarios ofrecidos mencionan las personas y la duración.
5. Una reserva de un LUGAR con aforo rechaza más personas de las que caben.
6. El calendario muestra «N personas» y sus nombres en el detalle; el historial del contacto dice «Servicio (N personas)».

## Cita en curso

Cubierto por `tests/unit/booking-now.test.ts` (la regla) y a ojo en pantalla (el parpadeo):

1. Toda cita **agendada** cuyo horario incluya la hora actual parpadea con un aro del color de la cita y lleva un punto
   rojo: en el calendario de día y semana, en la vista de mes (primero, para que no queden tras el «+N más») y con la
   etiqueta «En curso» en la Lista. **Sin tope**: si coinciden 1, 2 o 20, todas parpadean.
2. Bloqueos, canceladas, no-show y realizadas no parpadean. Al terminar su horario dejan de parpadear solas (la hora
   se actualiza cada 30 s, sin recargar); la línea roja de «ahora» también se mueve sola.
3. Con «reducir movimiento» activado en el sistema no hay parpadeo; el punto rojo y el texto para lectores de pantalla
   («En curso») siguen marcándola.

## Seguimiento de citas por resolver (opcional, apagado por defecto)

Cubierto por `tests/unit/booking-pending.test.ts` (la regla y el texto del LED) y `tests/unit/close-booking.test.ts` (la venta);
la pantalla se revisa a ojo. **Todo viene apagado**: un negocio que no toca nada no ve ningún cambio (ni siquiera hace
peticiones de más).

1. Ajustes → Agenda → «Seguimiento de citas por resolver» trae tres casillas, sin marcar: resolver citas pasadas registrando la venta,
   resaltar en amarillo las pendientes y LED rojo en el menú.
2. **Resolver**: con la primera encendida, «Realizada» (en el detalle del calendario o en la Lista) abre «Se realizó la cita» con el
   monto del servicio de esa cita ya puesto, método de pago y nota, y «Pasar a CLIENTE». Confirmar marca la cita realizada, registra el
   cobro como pago manual (aparece en Pagos y suma en «Cobrado») y mueve al contacto a CLIENTE. Sin el permiso «Cobrar / pagos» o con
   Pagos apagado solo se ofrece pasar a CLIENTE. Si una parte falla, la cita queda marcada y se dice cuál falló. «No asistió» y «Cancelar» no cambian.
3. **Amarillo**: una cita agendada que ya terminó (hasta 14 días atrás) parpadea en amarillo en el calendario y en la Lista, con «Por
   resolver»; el detalle dice «ya terminó: ¿se realizó?». Al resolverla deja de parpadear. Con «reducir movimiento» queda fija.
4. **LED rojo**: un punto rojo que parpadea en «Seguimiento» (menú) y en la pestaña CITAS cuando hay una cita en curso o por resolver; al
   pasar el cursor dice cuántas. El menú se refresca cada minuto solo si el LED está encendido.
5. El parpadeo de «en curso» (rojo/color de la cita) que ya existía no cambia.
