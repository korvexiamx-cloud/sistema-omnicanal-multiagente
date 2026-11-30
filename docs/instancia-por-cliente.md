# Una instancia por cliente

Sistema Omnicanal se puede desplegar de dos formas con el **mismo código y la misma imagen**:

- **Instancia dedicada**: un negocio por instalación (su base de datos, su dominio, su servidor).
- **Hub multi-negocio**: varias organizaciones en una sola instalación, administradas por el operador (`PLATFORM_MODE=on`, el valor por defecto).

El **operador** es quien instala y da soporte (una agencia, una empresa o tú mismo). Su marca es configuración, no código.

## Configuración del operador

Todas las variables son opcionales; sin ellas la instancia se ve genérica («Sistema Omnicanal»). Ver `.env.example`.

| Variable | Para qué |
|---|---|
| `OPERATOR_NAME`, `OPERATOR_SHORT_NAME` | Nombre con el que se habla del operador en los textos |
| `OPERATOR_PLATFORM_NAME` | Nombre del producto (pestaña, pantalla de entrada, 2FA) |
| `OPERATOR_SUPPORT_LABEL` | Rótulo del chat de soporte |
| `OPERATOR_SITE_URL`, `OPERATOR_PANEL_URL` | Web del operador y panel de administración |
| `OPERATOR_EMAIL`, `OPERATOR_PHONE` | Contacto mostrado a los negocios |

Cada negocio, además, pone su propio nombre, color, logo e icono desde **Ajustes** (white-label por organización).

## Giros por instancia

`VERTICALS_ENABLED` (ids separados por coma, p. ej. `dentista,gimnasio`) limita los giros que se ofrecen al crear negocios. Los negocios que ya tienen otro giro lo conservan. Sin la variable se ofrecen todos.

## Modo plataforma

`PLATFORM_MODE=off` apaga la capa multi-negocio en una instancia dedicada. Cada pieza se puede controlar por separado:

| Variable | Si está apagada |
|---|---|
| `PLATFORM_SIGNUP` | 404 en el alta autoservicio |
| `PLATFORM_BILLING` | Nadie queda bloqueado por plan; sin pagos en línea ni estado de cuenta |
| `PLATFORM_SUPPORT` | Sin chat de soporte ni ítem en el menú |
| `PLATFORM_ADMIN_API` | Sin API ni pantallas de administración de clientes: `/admin/*`, `/api/admin/*`, el webhook de Stripe del operador (`/api/stripe/webhook`) y `/api/license/<clave>` responden 404 |

## Flota

Scripts y flujo para crear, versionar y monitorear muchas instancias: ver [`flota.md`](flota.md).

## Hoja de ruta

- **Llamadas con un agente de voz** (por ejemplo Fish Audio Agents): canal opcional por instancia que contesta llamadas, se integra a la bandeja y reutiliza el agente existente. Pendiente: confirmar soporte de español y números locales con el proveedor.
- Respaldos diarios automáticos por instancia con restauración probada.

## Desarrollo

- Usa `pnpm@11.5.0` (campo `packageManager`); Node ≥ 20. Compuertas: `pnpm typecheck`, `pnpm lint`, `pnpm test`.
- Pruebas de neutralidad: `tests/unit/neutralidad-nucleo.test.ts` (ninguna marca ni negocio concreto en `src/`), `neutralidad-giro.test.ts`, `paquetes-giro.test.ts` y `operador.test.ts`.
- El núcleo no debe centrarse en un solo negocio: diseño genérico y pruebas con giros inventados.
