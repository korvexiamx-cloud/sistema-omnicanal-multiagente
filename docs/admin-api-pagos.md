# API de administrador: registrar un pago de un cliente

`POST /api/admin/clients/{id}/mark-paid` (súper-admin: la sesión del CRM, o —para
automatizar— la llave opcional `ADMIN_SERVICE_KEY`). Desde que el panel vive dentro del
CRM, el cobro con Stripe llama a esta misma función en el mismo proceso; la ruta queda
para quien quiera registrar pagos desde otro sistema. Registra el pago de la mensualidad de una organización
cliente: mueve `last_payment_at`, opcionalmente el siguiente vencimiento, y emite
un folio (`client_payment.folio`) si el cliente tiene monto de plan.

## Cuerpo

| Campo | Tipo | Notas |
|---|---|---|
| `nextPaymentDueAt` | string (fecha) o `null` | Nuevo vencimiento; `null` lo deja igual. |
| `method` | string ≤ 40, opcional | Transferencia, tarjeta… |
| `notes` | string ≤ 200, opcional | |
| `idempotencyKey` | string ≤ 200, opcional | Llave de idempotencia (p. ej. la referencia del cobro en Stripe). |

## Respuesta

`{ "ok": true, "folio": 123 | null, "duplicate": false }`

## Idempotencia

Con `idempotencyKey`, la llave se guarda en `client_payment.reference`
(migración 0160) con un índice único parcial `(organization_id, reference)
WHERE reference IS NOT NULL`. Repetir la misma llave para la misma organización
devuelve el **mismo folio** con `duplicate: true` y **no** registra otro pago ni
vuelve a mover el vencimiento. Dos llamadas simultáneas son seguras: el índice
deja pasar a una sola y la otra recibe el folio de la ganadora.

Salvedad: si el cliente no tiene monto de plan no se crea fila de pago (no hay
folio), así que no hay dónde guardar la llave; en ese caso solo se actualizan
las fechas (el vencimiento es absoluto, repetirlo no lo extiende de nuevo).
Sin `idempotencyKey` el comportamiento es el de siempre.

Prueba: `tests/unit/mark-paid-idempotencia.test.ts`.
