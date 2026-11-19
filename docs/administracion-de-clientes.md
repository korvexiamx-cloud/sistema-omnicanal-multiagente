# Administración de clientes

El panel del **operador** (quien vende o administra el CRM para varios negocios) vive **dentro del CRM**, en `/admin`. Antes era una app aparte con su propia base SQLite, su login y su 2FA; ahora todo es interno:

- **Un solo login**: entra el súper-admin de la instancia con su cuenta del CRM y, si la activó, su verificación en dos pasos (Ajustes → Seguridad).
- **Una sola base**: lo que guardaba el panel (pagos, licencias, configuración de Stripe) está en Postgres, en las tablas de la migración `0184_admin_integrado`.
- **Sin llamadas HTTP internas**: las pantallas llaman directo a las funciones de `src/server/admin/*`.

## Quién entra y cuándo existe

| Condición | Resultado |
|---|---|
| `PLATFORM_ADMIN_API` encendido (por omisión, también con `PLATFORM_MODE=on`) | El panel existe |
| `PLATFORM_ADMIN_API=off` (o `PLATFORM_MODE=off` sin `PLATFORM_ADMIN_API=on`) | `/admin/*`, `/api/admin/*`, `/api/stripe/webhook` y `/api/license/*` responden **404** y el menú no muestra «Administración» |
| Súper-admin (usuario con `is_super_admin`, que se marca solo en el primero de la instancia, o un correo en `SUPERADMIN_EMAILS`) | Entra |
| Cualquier otra persona | Se le manda a la Bandeja; las acciones de servidor devuelven «No autorizado» |

`ADMIN_SERVICE_KEY` ya **no es necesaria**. Si la defines (mínimo 32 caracteres), sirve solo para **automatizar** la API `/api/admin/*` desde otro programa (`Authorization: Bearer …`); actúa como el primer correo de `SUPERADMIN_EMAILS`. Contrato de ejemplo: [`admin-api-pagos.md`](admin-api-pagos.md).

## Pantallas

| Pestaña | Ruta | Qué hace |
|---|---|---|
| Clientes | `/admin/clients` | Lista con filtros por estado, avisos de vencimiento, alta de clientes y catálogo de **planes** |
| Ficha del cliente | `/admin/clients/<id>` | Registrar pago, suspender/reactivar, eliminar (solo suspendido, con triple confirmación), giro, plan y cobro, planes visibles para pagar en línea, cuentas de equipo, consumo del mes, quién paga la IA y la voz, llaves de IA y Fish Audio, multiplicadores, canales, agentes y ubicaciones |
| Solicitudes | `/admin/signups` | Aprobar (enlace de activación de un solo uso) o rechazar las solicitudes de alta; días de prueba |
| Contabilidad | `/admin/accounting` | Cobros recibidos por Stripe, totales por moneda y por cliente; «eliminar» un pago de prueba solo lo oculta |
| API de IA | `/admin/ai-usage` | Por mes: lo que te deben por IA y voz, costo real, ganancia y marca de «pagó» |
| Formato de pago | `/admin/payment-format` | Conectar Stripe, secreto del webhook y planes visibles |
| Chat de clientes | `/admin/support` | Contestar el chat de Soporte de cada negocio (texto, archivos, stickers) |
| App de Meta | `/admin/meta` | Credenciales de la app de Meta y conexiones de los clientes (funciona aunque la capa de plataforma esté apagada) |

## Cobro en línea con Stripe (opcional)

1. En **Formato de pago**, pega tu llave secreta (`sk_…`/`rk_…`). Se verifica con Stripe y se guarda **cifrada** (`ENCRYPTION_KEY`); solo se muestran sus primeros y últimos caracteres.
2. En Stripe → Desarrolladores → Webhooks agrega el endpoint `<APP_BASE_URL>/api/stripe/webhook` con los eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid` e `invoice.created`, y pega el «secreto de firma» (`whsec_…`).
3. Elige los **planes visibles** (generales, o una selección propia por cliente desde su ficha). Un plan debe costar al menos 10 pesos para poder cobrarse en línea.

Lo que hace el webhook al confirmarse un pago (`src/server/admin/apply-payment.ts`):

1. Asigna el plan, sus topes y el vencimiento (una sola vez: se guarda en `payment_step`).
2. Aplica los agentes de IA que incluye el plan.
3. Registra el pago con la referencia de Stripe como llave de idempotencia (un reintento devuelve el mismo folio).
4. Reactiva el servicio si estaba suspendido.
5. Anota el cobro en Contabilidad.

Es **idempotente**: el mismo evento, o dos eventos del mismo cobro, no duplican el pago ni extienden dos veces el vencimiento; si algo falla a medias, el evento queda reintentable y Stripe lo reenvía. Cada renovación de una suscripción suma una línea «Consumo de IA y voz» (con IVA) y avanza «cobrado hasta» una sola vez por factura.

Sin llave o sin webhook, «Mi plan» no muestra pagos y nada más cambia: es un conector **opcional**.

## Licencias de instancias entregadas

`GET /api/license/<clave>?v=<versión>` responde `active`, `grace` o `suspended` para las instalaciones que ya recibieron una clave `lic_…`. Se conserva por compatibilidad y **no tiene pantalla**: la clave solo existe en la base como hash SHA-256 (más los últimos 4 caracteres). Límite de 30 consultas por minuto por IP y formato validado antes de tocar la base. Las funciones para crearlas están en `src/server/admin/licenses.ts`.

## Qué cambió respecto al panel aparte

- Se quitaron el login propio, el 2FA propio y el cambio de imagen de marca del panel: ahora rige la cuenta del CRM.
- Los agentes de IA que incluye un plan se guardan en `billing_plan.max_agents` (antes en un ajuste local).
- `ADMIN_PANEL_URL`, `CRM_BASE_URL` y `PUBLIC_URL` ya no existen; el webhook y los enlaces de pago salen de `APP_BASE_URL`.
- Las rutas `/api/billing/plans` y `/api/billing/checkout` (que el CRM le pedía al panel) se eliminaron: «Mi plan» llama a `src/server/admin/payment-portal.ts` en el mismo proceso.
- Para migrar datos de un panel anterior (pagos de Stripe, licencias) a estas tablas, exporta el SQLite e insértalos con un script propio: la estructura es la misma, con importes en centavos.

## Pruebas

- `tests/unit/admin-integrado-puro.test.ts`: estados, vencimientos, IVA, firma del webhook, cobro de IA por mes y licencias.
- `tests/unit/admin-integrado-puerta.test.ts`: la puerta (404 con la capa apagada, solo súper-admin) y la validación de las acciones.
- `tests/unit/sim/admin-integrado.test.ts`: contra Postgres real en memoria con la migración 0184 — configuración cifrada, contabilidad, licencias, webhook idempotente y rutas públicas.
