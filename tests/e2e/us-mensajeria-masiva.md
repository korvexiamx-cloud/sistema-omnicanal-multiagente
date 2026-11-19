# Guion E2E — Mensajería masiva

> Conducido con Playwright (MCP) contra `pnpm dev` con wa-mock.
> Requiere `MENSAJERIA_MASIVA=on`; sin la bandera, `/bulk-messages` da 404 y
> el ítem de menú no aparece. Aún sin arnés automatizado en
> `scripts/e2e-selftest.mjs` — pendiente de extender el harness (ver nota al
> final).

## Alcance y opt-in

1. Con la bandera apagada: `GET /bulk-messages` → 404, `POST
   /api/bulk-messages` → 404, sin ítem "Mensajería masiva" en el menú.
2. Encender `MENSAJERIA_MASIVA=on`. Crear un contacto A (nunca escribió,
   solo alta manual) y un contacto B (le llegó un mensaje entrante por el
   wa-mock, conversación real).
3. Crear campaña con una plantilla aprobada, seleccionando A y B a mano.
   ✅ Solo B queda como destinatario real; A no aparece en el detalle de la
   campaña (opt-in: nunca escribió).
   ✅ Si ningún seleccionado cumple opt-in → 422 `no_recipients`.

## Envío y ventana de 24 h

4. Con B: su último entrante fue hace más de 24 h → la campaña lo manda.
   ✅ Estado del destinatario pasa a "Enviado"; aparece un mensaje tipo
   plantilla en su hilo de la Bandeja; el outbox del wa-mock registra
   `type: "template"`.
5. Repetir con un contacto C cuyo último entrante fue hace <24 h.
   ✅ Se omite (`status: "skipped"`) con el mensaje "Te escribió hace menos
   de 24 h…" — no se gasta plantilla.
6. Contacto D sin teléfono ni `waUserId` (solo llegó con datos incompletos).
   ✅ Se omite con "sin teléfono ni identidad de WhatsApp".

## Por etapa del pipeline

7. Mover 3 leads a la etapa "Interesado"; crear campaña filtrando por esa
   etapa (sin selección manual).
   ✅ Los 3 contactos (los que cumplen opt-in) entran como destinatarios,
   sin duplicar si alguno también se eligió a mano.

## Progreso y cancelación

8. Campaña con varios destinatarios: abrir `/bulk-messages` en dos pestañas.
   ✅ La barra de progreso y los contadores (enviado/omitido/fallido) se
   actualizan en ambas por SSE (`bulk.progress`) sin recargar.
9. Cancelar una campaña a media corrida.
   ✅ Lo ya enviado queda enviado; lo pendiente se queda `pending` y el
   estado de la campaña pasa a "Cancelada"; `POST .../cancel` en una
   campaña ya terminada → 409 `not_running`.

## Validaciones

10. Crear campaña con plantilla NO aprobada → 422 `invalid`.
11. Crear campaña sin destinatarios (ni etapa ni contactos) → 422
    `no_recipients`.
12. Rol "member" (agente, no admin): `/bulk-messages` → redirige a
    `/inbox`; `POST /api/bulk-messages` → 403 `forbidden`.

---

**Pendiente**: automatizar este guion en un `scripts/e2e-bulk-messages.mjs`
(mismo patrón que `scripts/e2e-templates-sync.mjs`) y engancharlo a
`pnpm test:e2e` — hoy este `.md` es manual, lo que no cumple la Definición de
Hecho reforzada del repo (`CLAUDE.md`) hasta que se extienda el arnés.
