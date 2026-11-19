# Guion E2E — US2: Contactos y pipeline kanban

> Conducido con Playwright (MCP) contra `pnpm dev` con el entorno de pruebas
> interno. Continúa el estado del guion de US1 (contactos ya creados por
> mensajes entrantes).

## Auto-registro (FR-010)

1. Abrir `/contacts`.
   ✅ Los remitentes de US1 ("Cliente E2E", "Cliente Frio") existen como
   contactos con su nombre de perfil y teléfono.
2. Abrir `/pipeline`.
   ✅ Cada contacto tiene su tarjeta en la etapa "Nuevo" con última actividad.

## Kanban (FR-011/FR-012)

3. Arrastrar la tarjeta "Cliente E2E" de "Nuevo" a "En conversación".
   ✅ La tarjeta cambia de columna.
4. Recargar la página.
   ✅ La tarjeta sigue en "En conversación" (persistencia).
5. La tarjeta muestra contacto + última actividad + enlace que abre su
   conversación en la bandeja (`/inbox?contact=...`).

## Etapas fijas

6. El tablero muestra siempre las mismas 6 etapas, en mayúsculas y en este
   orden: NUEVO, EN CONVERSACIÓN, INTERESADO, CLIENTE, STAFF, PERDIDO. No hay
   botón «Gestionar etapas».
7. La API no permite crear (405), borrar (405) ni renombrar/reordenar etapas
   (el PATCH con `name`, `position`, `kind` o `isStaff` se rechaza). Solo se
   editan los textos del agente por etapa (Agente → Automatización).
8. STAFF no cuenta en «Pipeline abierto» ni en el embudo de Informes, y el
   agente de IA nunca mueve a un lead ahí: los contactos del equipo caen solos.

## Bitácora de etapas

Automatizado en `scripts/e2e-bitacora-etapas.mjs`. El tablero dice dónde está
cada lead HOY; la bitácora es lo que permite preguntar qué pasó antes.

8. **Nace con su evento**: provocar un entrante de un número nuevo.
   ✅ El lead aparece en la primera etapa y su primer movimiento queda
   registrado (sin etapa de origen).
9. **Mover deja renglón**: arrastrar la tarjeta a otra columna.
   ✅ Queda un movimiento con de-dónde, a-dónde, cuándo y quién lo movió.
   ✅ Reordenar dentro de la MISMA columna no inventa un movimiento.
10. **Perder exige motivo**: arrastrar a la etapa perdida.
    ✅ Se abre el diálogo. Si se cancela, la tarjeta ni se movió.
    ✅ Por API sin motivo → **422** `loss_reason_required`, y el lead se queda
    donde estaba.
    ✅ Con motivo → el motivo y la nota quedan en la bitácora.
    ✅ Un INSERT directo en la base de un movimiento a "perdido" sin motivo lo
    rechaza el CHECK `lse_loss_reason_ck`: la regla no depende de la ruta.
11. **Todos los caminos pasan por la puerta**: `POST /api/bot/reset` deja su
    movimiento como `sistema`, y eliminar una etapa con reubicación deja un
    evento por cada lead reubicado.

## Alta manual de prospectos

Automatizado en `scripts/e2e-alta-manual.mjs`. El embudo ya no depende de que
la gente llegue por WhatsApp.

12. **"Nuevo contacto"** en Contactos: nombre, teléfono, fuente y etapa inicial.
    ✅ El prospecto aparece en el **Pipeline**, en la etapa elegida — no solo en
    la lista de contactos.
    ✅ Su nacimiento queda en la bitácora marcado como capturado por el dueño.
13. **El teléfono exige código de país.** Un número local crearía un contacto
    que jamás casaría con los mensajes entrantes, porque Meta manda la identidad
    completa.
    ✅ Con guiones o letras → **422** explicando la regla.
    ✅ Un teléfono repetido → **409**, y se ofrece abrir a quien ya existe en vez
    de un error seco.
14. **La fuente capturada manda; lo que nadie capturó no se inventa.**
    ✅ Quien llegó por WhatsApp queda "sin identificar" y marcado como deducido.
    ✅ La etiqueta de fuente solo se muestra cuando alguien la capturó.
15. **Escribir primero**: el botón de enviar abre el panel de plantillas.
    ✅ Solo plantillas aprobadas: iniciar con texto libre lo prohíbe Meta.
    ✅ Con la ventana de 24 h abierta se avisa en vez de gastar una plantilla.

## Monto de la negociación

Automatizado en `scripts/e2e-monto-pipeline.mjs`. El tablero cuenta personas;
esto le agrega cuánto dinero hay en cada columna.

16. **El monto ya no se captura ni se ve en la tarjeta ni en el cajón**: lo que se muestra es el concepto del
    Catálogo (ver «Historial de servicios»). La API sigue aceptando `amountCents` (informes, Pagos).
    ✅ Guardarlo por API **no mueve** la tarjeta, y mover la tarjeta no borra el monto.
    ✅ `null` borra el monto: un trato sin número no vale cero, no se sabe.
17. **Conteo por columna** en el encabezado de cada etapa: «5 personas». Sin dinero.
    ✅ Lo calcula el servidor con una consulta agregada (`server/leads/totals.ts`);
    al arrastrar el cliente lo ajusta al instante y el siguiente refetch lo
    reconcilia.
    ✅ La columna NO muestra sumas de dinero ni pie de «sin monto» / «otra moneda».
    ✅ Arriba, «Pipeline abierto: N personas» (etapas abiertas, sin Cliente ni
    Perdido): ya no muestra monto.
    ✅ Un trato nuevo nace SIN monto (null) (`lib/pipeline-defaults.ts`).
18. **La moneda se elige** en Ajustes → Marca.
    ✅ El tablero la refleja.
    ✅ Un importe ya capturado conserva la suya: cambiar el ajuste no
    reinterpreta pesos como dólares.

## Prioridad

Automatizado en `scripts/e2e-prioridad.mjs`. A quién atender primero. Es AUTOMÁTICA: la calcula el código
(`lib/lead-priority.ts`, aplicada por `server/leads/priority-refresh.ts`) y nadie la captura a mano.

19. **Se calcula sola** por la posición de la etapa entre las abiertas, citas próximas, cobros pendientes y actividad.
    ✅ Lead nuevo en la 1.ª etapa abierta: BAJA. 2.ª: MEDIA. 3.ª o posterior con actividad reciente: ALTA.
    ✅ Cita próxima o cobro pendiente: ALTA. Sin actividad hace 7 días o más: BAJA.
    ✅ STAFF, PERDIDO y un CLIENTE sin nada pendiente: sin prioridad.
20. **Nadie la fija a mano.** El PATCH del trato con `priority` ya no existe (422 «nada que actualizar») y el cajón
    solo la muestra.
21. **Se ve donde se trabaja**: etiqueta en la tarjeta del Pipeline y en la lista de Contactos, que además ordena
    alta primero y deja al final a quien no tiene prioridad. Se recalcula al abrir el Pipeline o Contactos, al
    agendar, al mover de etapa y cada 5 minutos (`server/leads/priority-sweeper.ts`).

## Historial de servicios (`lead_item`)

El contacto tiene UN trato; lo que quiso o compró (uno o varios servicios, a la vez o con el tiempo) cuelga de él.

25. **Con cita se llena solo**: al agendar, una fila por cita con el concepto del Catálogo (`recordBookingItem`).
    ✅ Reintentar no duplica (único por `booking_id`). Su estado sale de la cita: agendada = Agendado, realizada =
    Comprado, cancelada o no-show = Cancelado.
    ✅ Las citas que ya existían se respaldan en la migración 0117.
26. **A mano** desde el cajón del trato → «Servicios» → Agregar: del Catálogo (si el negocio lo tiene) o con un
    concepto libre, con estado Interesado / Agendado / Comprado. Las filas de cita no se editan ni se borran a mano.
27. **La tarjeta muestra el concepto vigente** (el más reciente que no está cancelado); sin historial no muestra nada.

## El trato, abierto desde el tablero

Conducido con Playwright (MCP). No trae guion automatizado propio a propósito:
el cajón no agrega comportamiento de servidor — usa los mismos endpoints que ya
cubren `e2e-monto-pipeline`, `e2e-prioridad`, `e2e-bitacora-etapas` y
`e2e-ficha-lead`. Lo que se verifica aquí es el cableado.

22. **Clic en la tarjeta** (en el cuerpo, no en un control).
    ✅ Abre un cajón con quién es, sus servicios, prioridad (solo lectura), etapa y ficha, sin salir
    del tablero.
    ✅ **Arrastrar sigue funcionando**: el sensor solo activa el arrastre a los
    6 px, así que un clic quieto nunca llega a serlo.
    ✅ Y soltar tras arrastrar **no** abre el cajón.
    ✅ Tocar el enlace de la conversación en la tarjeta NO abre además el cajón.
    ✅ Escape lo cierra; en móvil ocupa 345 px de 375 sin scroll horizontal.
23. **Se edita desde dentro** y el tablero lo refleja al instante.
    ✅ Servicios y etapa se guardan sin cerrar el cajón.
    ✅ El cajón lee del tablero, no de una copia: lo que se cambia se ve.
24. **Perder exige motivo también desde aquí.** Es la misma puerta que el
    arrastre, no una segunda regla que se puede olvidar.
    ✅ Mover a la etapa perdida abre el diálogo de motivo por encima del cajón.
    ✅ Si se cancela, el lead se queda donde estaba y el cajón sigue abierto.

## Contactos (FR-013)

22. Buscar por "Frio" → filtra; editar notas → persiste; archivar → desaparece
    de la lista (visible con "Ver archivados"); desarchivar → vuelve.

## Historial con precios

Cubierto por `tests/unit/lead-items.test.ts` (el total) y a ojo en pantalla:

28. Cada servicio del historial (cajón del trato) muestra **lo que se cobra** junto a la fecha; al agregar a mano se puede poner
    un precio (vacío = el del Catálogo si el servicio viene de ahí, o sin precio). Los de cita de grupo ya traen el monto
    multiplicado por las personas si el servicio cobra por persona. Abajo, el **Total** (sin cancelados; si hay monedas
    distintas no se suma).
29. En **Contactos**, el botón «Historial de servicios y cobros» de cada fila abre la misma lista (solo lectura) con su total.

## Pagos manuales

Cubierto por `tests/unit/payments-summary.test.ts` y `tests/unit/manual-payment.test.ts`; la pantalla se revisa a ojo:

30. **Contabilidad → Cobranza → Pagos → «Registrar pago manual»**: se elige a quién, el monto, el método (efectivo, transferencia,
    tarjeta de terminal u otro), la fecha (hoy o anterior; nunca futura) y una nota; si el contacto tiene servicios en su historial
    se puede ligar el pago a uno (solo a uno SUYO).
31. El pago manual aparece en la misma lista que los links de Stripe, ya como **Pagado** y con su método, y **suma en «Cobrado»**
    (y en «Total de cobros» / «Pagados»). Con monedas distintas no se suman y se avisa. Se puede eliminar uno capturado por error.
32. Registrar un pago NO manda nada al cliente, NO lo mueve de etapa y NO dispara conversiones: es llevar la cuenta.
33. Mismo permiso («Cobrar / pagos») y misma bandera `PAGOS` que los links de cobro.
