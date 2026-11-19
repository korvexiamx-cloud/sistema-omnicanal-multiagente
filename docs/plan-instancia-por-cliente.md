# Plan: una instancia por cliente, núcleo neutral y llamadas con Fish Audio

> Documento de seguimiento. Sirve para retomar el trabajo desde cualquier equipo. Actualízalo al cerrar cada fase.
> Última actualización: 2026-11-12 (fases 1 a 3 en `main`; la 4 en análisis).

## Objetivo
Vender el operador CRM como **una instancia por cliente** (su propio sistema o VPS, con su base de datos y su dominio), con **el mismo código y la misma imagen** para todos: nada de forks. El núcleo debe quedar lo más **neutral** posible (sin marca ni giro fijos) para que aplique a cualquier negocio. Las apps y webs de cada cliente viven en **repos aparte** y consumen la API del CRM (`/api/bot/*`, MCP, webhooks); no engordan el núcleo.

## Estado de las fases

| Fase | Qué es | Estado | PR |
|---|---|---|---|
| 1 | Auditoría y red de seguridad: línea base + prueba de neutralidad | ✅ Hecha | #757 |
| 2 | Marca configurable: el «operador» de la instancia (`OPERATOR_*`) | ✅ Hecha | #758 |
| 3 | Giros por instancia (`VERTICALS_ENABLED`) y contrato por giro principal | ✅ Hecha (versión ligera) | #759 |
| 4 | `PLATFORM_MODE`: apagar la capa de plataforma en instancias dedicadas | ✅ Hecha (versión ligera, ver abajo) | PR de `feat/platform-mode` |
| 5 | Prueba de neutralidad: 3 organizaciones de giros distintos | ✅ Hecha | PR de `feat/neutralidad-3-giros` |
| 6 | Flota: aprovisionar, actualizar, respaldar y monitorear instancias | 🟡 Parcial (scripts y workflow listos, sin probar contra Coolify/ghcr; ver `docs/flota.md`) | PR de `feat/flota` |
| 7 | Canal de llamadas con Fish Audio | ⬜ Pendiente (7.0 es una prueba de viabilidad) | — |

### Fase 1 (hecha): auditoría
- Línea base sobre `main`: `typecheck`, `lint` y la suite completa en verde.
- `tests/unit/neutralidad-nucleo.test.ts`: ningún nombre de negocio real en `src`, el núcleo no importa módulos de giro, y un **trinquete de marca**: las menciones al operador por archivo no pueden aumentar ni aparecer en archivos nuevos (línea base en `tests/unit/neutralidad-baseline.json`; al limpiar menciones se **baja** el número, y la prueba falla si la línea base queda por encima de la realidad).
- Hallazgos: las reglas de agenda («primera visita» con ciertas personas, sillas) son **configuración por organización**, no código; los giros ya eran registros de datos aislados.

### Fase 2 (hecha): operador de la instancia
- `src/lib/operator.ts`: el operador (empresa que vende y da soporte; hoy el operador), distinto de la marca de cada negocio. Valores por defecto = los de siempre; cada instancia puede traer los suyos con variables de entorno, **sin reconstruir la imagen**.
- Variables (todas opcionales): `OPERATOR_NAME`, `OPERATOR_SHORT_NAME`, `OPERATOR_PLATFORM_NAME`, `OPERATOR_SUPPORT_LABEL`, `OPERATOR_SITE_URL`, `OPERATOR_PANEL_URL` (también vale `ADMIN_PANEL_URL`), `OPERATOR_EMAIL`, `OPERATOR_PHONE`. Ver `.env.example`.
- Cliente: `OperatorProvider` / `useOperator` / `OperatorText`. El diccionario inglés usa patrones `{0}` para las frases que nombran al operador.
- Menciones al operador en `src/`: 324 → 260.
- **Fuera de esta fase (pendiente menor):** logos `crm-*.png`; nombre por defecto de los negocios nuevos (`DEFAULT_BRANDING.name`); etiquetas de la bitácora («el operador cambió cuántos agentes…»). **No tocar por diseño:** el valor guardado `"operator"` en `ai_source` / `voice_source` / `providedBy` (rompería datos y migraciones) y los contratos con terceros (`X-Webhook-Signature`, formato `AGENT-BUNDLE v1`).

### Fase 3 (hecha, versión ligera): giros
- Los giros ya eran registros de datos aislados (41 giros, 12 plantillas de agente, temas de tarjeta, módulos sugeridos) y vigilados por `tests/unit/neutralidad-giro.test.ts`. **No se movieron datos.**
- `VERTICALS_ENABLED` (ids de giros principales separados por coma, p. ej. `dentista`): la instancia solo ofrece esos giros al **asignar**; los negocios que ya tienen otro giro lo conservan. Sin la variable, los 10 principales de siempre.
- `tests/unit/paquetes-giro.test.ts`: contrato de cada giro principal (definición, utilidades, plantilla de agente, tarjeta que resuelve, módulos sugeridos).
- Pendiente menor: `agentes_ia` no tiene diseño propio de tarjeta de cliente frecuente (usa el genérico).

### Fase 4 (hecha, versión ligera): `PLATFORM_MODE`
Implementado en `src/lib/platform-mode.ts` (`PLATFORM_MODE` + `PLATFORM_SIGNUP|BILLING|SUPPORT|ADMIN_API`, todo `on` por defecto; ver `.env.example`): `signup` → 404 en `/activar` y `/api/public/signup/activation`; `billing` → `planLocked` siempre `false`; `support` → 404 en `/soporte` y `/api/support/*` y sin ítem en el menú; `adminApi` → `withSuperAdmin` responde 404. Prueba: `tests/unit/platform-mode.test.ts`. **Pendiente menor:** las páginas `/admin/*` (UI) siguen existiendo (sus APIs ya responden 404); `/account` («Mi plan») no se adaptó con `billing` apagado; pagos en línea (`payment-portal`) y alta en `/register` no se tocaron. Análisis original:
Meta: que una instancia dedicada **no cargue la capa de plataforma** (la del hub multi-negocio del operador). Hallazgos del análisis:

- **Piezas de plataforma:** 41 rutas bajo `src/app/api/admin/*` (`withSuperAdmin` en `src/lib/api.ts`, autenticación por `ADMIN_SERVICE_KEY` o por súper-admin de sesión en `src/lib/auth/session.ts`), alta autoservicio (`server/signup`, `app/(auth)/activar`, `app/api/public/signup/activation`), chat de Soporte (`/soporte`, `app/api/support/*`, `server/support`), cobros y estado de cuenta (`server/admin/statement*`, `payment-portal`), fuente y multiplicador de IA/voz (`lib/ai-source.ts`, `lib/usage-charge.ts`), prueba y bloqueo por plan (`lib/trial.ts`).
- **Ojo con el bloqueo por plan:** `isPlanLocked` (`lib/trial.ts`) bloquea a una organización **sin plan de ningún tipo**, con prueba vencida o con pago vencido; se calcula en `server/admin/clients.ts` (dos sitios: `getOrganizationServiceStatus` y el resumen del cliente) y lo leen `app/(app)/layout.tsx`, `lib/auth/session.ts`, el pipeline del agente, recordatorios, silencio y mensajes masivos. En una instancia dedicada **sin facturación**, una organización sin plan quedaría bloqueada: hay que apagarlo o crearla con ciclo `vitalicio` (que nunca vence).
- **Diseño propuesto:** un preset `PLATFORM_MODE=on|off` (por defecto `on` = hoy) con interruptores sueltos que lo sobreescriben: `PLATFORM_SIGNUP`, `PLATFORM_BILLING`, `PLATFORM_SUPPORT`, `PLATFORM_ADMIN_API` (cada uno `on|off`). Una instancia dedicada con `off` apaga todo; si el operador quiere administrarla a distancia puede dejar `PLATFORM_ADMIN_API=on` (y `PLATFORM_SUPPORT=on` para el chat).
  - `signup` → 404 en `/activar` y `/api/public/signup/*`.
  - `billing` → `planLocked` siempre `false`; sin pagos en línea (`payment-portal`) ni estado de cuenta.
  - `support` → 404 en `/soporte` y `/api/support/*`; ítem «Soporte» fuera del menú (`components/nav-config.ts`, el `when` del ítem necesita un dato nuevo del layout).
  - `adminApi` → `withSuperAdmin` responde 404; `/admin/*` también.
- **Pendiente de decidir:** qué debe ver la pantalla «Mi plan» (`/account`) cuando `billing` está apagado (hoy mezcla plan, uso de WhatsApp y documentos legales).
- Pruebas: ambos modos (`on` = comportamiento de hoy; `off` = lo apagado responde 404 y nadie queda bloqueado), y el trinquete de neutralidad sigue en verde.

### Fase 5 (hecha): prueba de neutralidad
Hecha con el simulador: `GIROS_INVENTADOS` en `tests/unit/sim/giros10.ts` (renta de drones, escuela de buceo, yates; ninguno existe en el producto) se suma a los 10 de siempre (`GIROS_TODOS`) en las pruebas por giro de agenda, ficha/precio, cobro/traspaso y recorrido de compra: 287 pruebas en verde **sin editar el núcleo**. Falta (menor): los E2E de navegador (`scripts/e2e-*.mjs`) no se corrieron con estos giros. Criterio original:
Sembrar 3 organizaciones de giros distintos (inventados) y correr contra las 3 el simulador del agente (`tests/unit/sim/`) y los E2E. Criterio: una instancia con marca ajena y un giro nuevo funciona **sin editar el núcleo**.

### Fase 6 (pendiente): flota
- Script **`provision-cliente <nombre> <dominio> <giro>`**: crea en Coolify la app, la base de datos, el dominio con HTTPS y los secretos (`BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`, `META_WEBHOOK_VERIFY_TOKEN`…), crea al dueño y a la organización con el giro y la marca, y la registra. (Por confirmar: que Coolify permita automatizarlo por API.)
- **Imagen versionada** publicada en ghcr (SemVer + CHANGELOG, como hace el origen `kevinrivm/vocero-crm`), despliegue **escalonado** (primero una instancia canario) y rollback con un comando.
- **Respaldos** diarios por instancia a almacenamiento externo, con restauración **probada**; monitoreo de salud (`/api/health`) con alertas.
- **Registro de clientes** (nombre, dominio, versión, servidor).
- Ideas útiles del origen para llevarse (verificar primero si ya existen aquí): `pnpm doctor` / `init-env`, plantillas `fly.toml` / `railway.toml` / `render.yaml`, Embedded Signup v4 de Meta. **No se fusiona** el origen (diverge: ~60 mil vs ~145 mil líneas, 27 vs 181 migraciones).

### Fase 7 (pendiente): llamadas con Fish Audio Agents
Un agente de Fish contesta el teléfono y se integra al omnicanal. Datos verificados en `docs.fish.audio`:
- Agentes en **beta pública**; se asocian a un número y contestan llamadas entrantes (Twilio o SIP propio); también hay salientes (`POST /v1/agent/phone-calls`).
- **Precio:** $0.07 USD/min de conversación (incluye STT, TTS, base de conocimiento, herramientas y los modelos básicos, hoy como promoción); +$0.01/min de telefonía de Fish. **SIP importado y llamadas de WhatsApp: sin recargo de telefonía, renta ni transferencia.** $5 de prueba (~70 min); las llamadas de prueba en el Builder son gratis.
- **Números +52:** solo por importación SIP desde un operador propio (Fish solo vende números de EE.UU./Canadá). Confirmar con el operador que enruta el número.
- **Webhooks** `call.ended` y `call.analyzed`: firmados con `X-Fish-Webhook-Signature` (`t=…,v1=…`, HMAC-SHA256 de `{t}.` + cuerpo crudo; rechazar si `t` difiere más de 5 min); entrega al menos una vez, deduplicar por `event_id`; 10 s de timeout; `call.analyzed` trae transcripción (`items`), resumen y datos extraídos (`call.ended` **no**) y puede llegar antes que `call.ended`. El webhook de llamada entrante manda el número de quien llama y espera variables en **máx. 8 s**.
- **Transferir a una persona:** en frío con SIP REFER si el operador lo soporta (en Twilio hay que activarlo en el trunk); en caliente requiere configurar la terminación.
- **RIESGO PRINCIPAL:** **Live 3 habla solo inglés** (anuncio del 10-nov-2026). El español del agente completo no está confirmado.
- **Sin confirmar:** límites de llamadas simultáneas; cómo se activan las llamadas de WhatsApp.
- Ya existe en el CRM la key de Fish **por negocio** (`server/ai/fish-credentials.ts`, `lib/ai/fish-speech.ts`), hoy solo para la voz de las notas de audio.

Sub-fases:
- **7.0 Prueba de viabilidad (se puede hacer ya, en paralelo):** crear un agente en el Builder de Fish con voz en español mexicano y llamarlo desde el propio Builder (gratis): acento, latencia, nombres/fechas/cifras. Probar un número +52 por SIP con un operador. Decisión: si el español sale bien, seguir; si no, usar Fish solo como voz y mantener la conversación en el agente propio (más trabajo; medir latencia).
- **7.1** Endpoint de llamada entrante: busca o crea el contacto por teléfono y devuelve a Fish nombre, historial y datos del negocio (<8 s). Verificar la firma en todos los webhooks.
- **7.2** Herramientas del agente de Fish (webhook tools) hacia endpoints del CRM: catálogo, disponibilidad, agendar, crear lead, avisar a una persona. **Reutilizan el agente existente**: las reglas de cada negocio viven en un solo lugar, no se copian al prompt de Fish.
- **7.3** Post-llamada: `call.analyzed` → conversación del canal «llamada» en la bandeja, actualizar lead/contacto, crear tareas. Si la transcripción viene vacía por retención, pedirla a la API de sesiones.
- **7.4** Operación y cobro: canal opcional por instancia con bandera y cuenta de Fish propia del cliente; topes y registro de consumo (como lo de IA/voz); pasar a persona; plan B si Fish falla (desvío o buzón).
- **7.5** Opcionales: llamadas salientes (recordatorios), llamadas de WhatsApp.

## Orden sugerido
Fase 4 → 5 → 6 → 7 (7.0 puede ir ya). Si las llamadas son lo más pedido, adelantar 7.1–7.4 a justo después de la Fase 4.

## Decisiones pendientes del dueño
1. **Marca de las instancias dedicadas:** del cliente, del operador o a elección. (Hoy el operador es configurable; falta decidir el valor por defecto de una instancia nueva.)
2. **Hub actual:** ¿se conserva como plan económico (multi-tenant con `PLATFORM_MODE=on`)?
3. **Hospedaje y precios:** VPS propio en Coolify (recomendado) y la mensualidad; ¿se repercute o se incluye el costo de las llamadas?
4. Para la 7.0: cuenta de Fish (key y $5 de prueba) y un número mexicano de prueba.

## Cómo retomar en otra PC
1. Clona el repo y entra: `git clone https://github.com/your-org/open-crm.git`.
2. El repo exige **`pnpm@11.5.0`** (`packageManager`): usa `npx pnpm@11.5.0 <comando>`; **no** uses `npm install` (rompe vitest/JSX). Node ≥ 20. Instala con `npx pnpm@11.5.0 install`.
3. Gates (los mismos del CI): `npx pnpm@11.5.0 typecheck`, `lint` y `test` (la suite completa tarda ~9 min en un equipo normal; el CI tarda ~12 min). Dos fallas de `lectura-archivos` (video) pueden salir por el ffmpeg del equipo y ya fallaban en `main`.
4. Flujo de trabajo: rama nueva **desde `origin/main`**, PR hacia `main`, **sin staging**; no hacer commit ni push sin pedirlo. Nada centrado en un solo negocio (ni Dentálite ni otro): diseño genérico y pruebas con varios giros inventados.
5. Pruebas de este plan: `tests/unit/neutralidad-nucleo.test.ts` (y su `neutralidad-baseline.json`), `tests/unit/neutralidad-giro.test.ts`, `tests/unit/paquetes-giro.test.ts`, `tests/unit/operador.test.ts`.
6. En Windows, los reemplazos masivos de texto conviene hacerlos con un script Node (`fs.readFileSync(..., "utf8")`), no con Python por stdin (codificación), y ojo con los finales de línea CRLF.
7. Si usas Claude Code: pídele «lee `docs/plan-instancia-por-cliente.md` y continúa con la Fase 4».
