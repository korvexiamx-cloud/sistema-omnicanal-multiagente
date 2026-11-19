# Alta autoservicio con aprobación

Un negocio nuevo pide su cuenta, el súper-admin la aprueba, el negocio la activa y empieza una **prueba gratuita**. Todo lo demás (plan, llave de IA, agente por giro) lo hace el propio cliente desde su CRM. Este documento resume el diseño; el mapa de archivos está en `CLAUDE.md`.

## Flujo

1. **Solicitud** (`/solicitar`, enlace «Solicita una» en el login). Guarda una fila en `signup_request`; **no hay usuario ni organización todavía**. Anti-bots: campo trampa, tiempo mínimo y límite por IP (5/h) y global (300/día). Alertas automáticas de riesgo (tema que Meta prohíbe, correo desechable, acortador de enlaces, sin web, duplicado, sin verificar) que **avisan pero no rechazan solas**.
2. **Verificación del correo** (opcional): código de 6 dígitos con `SIGNUP_SMTP_URL` + `SIGNUP_MAIL_FROM`. Sin ellas el alta funciona igual y el súper-admin ve «correo sin verificar».
3. **Aprobación** en el panel de administración (`/admin/signups`): aprobar genera un **enlace de activación de un solo uso** (vence a los 7 días; solo se guarda su hash). Rechazar lo invalida.
4. **Activación** (`/activar?token=…`): la persona elige su contraseña y **ahí se crean** usuario y organización con la prueba. Si falla algo, se borra el usuario recién creado y el enlace sigue sirviendo.
5. **Prueba**: ciclo «días», sin plan del catálogo ni monto, 1 usuario y 1 ubicación, Laboratorio apagado, IA y voz **del operador** (el consumo se suma a la mensualidad). Al vencer, `planLocked` (ver `src/lib/trial.ts`): solo «Mi plan», agente en pausa; al pagar el webhook de Stripe del operador (`/api/stripe/webhook`) pone plan, topes y agentes y se desbloquea.
6. **IA y voz**: el cliente elige su propia llave o la del operador (se cobra aparte). Sin elegir no hay IA ni voz y **nunca cae en silencio a la llave de la instancia**. Detalle en `src/lib/ai-source.ts`.
7. **Base por giro**: botón del cliente que llena el comportamiento del agente (`src/lib/giro-agent-templates.ts`); nunca automático.

## Configuración (súper-admin)

- **Días de la prueba**: Administración → Solicitudes → «Prueba de las cuentas nuevas» (`GET/PUT /api/admin/trial-settings`; se guarda en `platform_setting`). Por defecto **7 días**. La prueba **no regala consumo de IA/voz**: el cliente elige su propia llave o la del operador, que se cobra aparte. Solo aplica a cuentas activadas desde entonces.
- **Planes**: Administración → Clientes → Planes (precio, ciclo mensual, usuarios, ubicaciones y agentes) y luego Formato de pago, paso 3.
- **Fuente de IA/voz de un cliente**: Administración → cliente → «Consumo del mes y API de IA» (`PATCH /api/admin/clients/[id]/ai-source`). `NULL` = negocio de siempre.

## Variables de entorno nuevas (todas opcionales)

| Variable | Para qué |
|---|---|
| `SIGNUP_SMTP_URL` | Servidor de correo del sistema (`smtps://usuario:clave@host:465`) para el código y el enlace de activación |
| `SIGNUP_MAIL_FROM` | Remitente de esos correos |

Para la opción «la del operador» deben existir `AI_API_KEY` y `AUDIO_API_KEY` en la instancia (como siempre).

## API (súper-admin: sesión, o `ADMIN_SERVICE_KEY` opcional para automatizar)

| Ruta | Qué hace |
|---|---|
| `GET /api/admin/signup-requests` | Bandeja de solicitudes |
| `POST /api/admin/signup-requests/[id]/approve` | Aprueba y devuelve el enlace (una sola vez) |
| `POST /api/admin/signup-requests/[id]/reject` | Rechaza, con motivo opcional |
| `GET/PUT /api/admin/trial-settings` | Días de la prueba |
| `PATCH /api/admin/clients/[id]/ai-source` | Fuente de IA y de voz de un cliente |

Rutas públicas (sin sesión, con límite por IP): `POST /api/public/signup/request`, `POST /api/public/signup/verify`, `GET/POST /api/public/signup/activation`.

## Migraciones

- `0170_solicitudes_de_cuenta`: tabla `signup_request` (global, sin organización hasta activar).
- `0171_fuente_ia_voz`: `organization.ai_source` y `voice_source` (NULL = como siempre, con CHECK).

Ambas solo **agregan** y son idempotentes; se pueden dejar al volver a un despliegue anterior.

## Seguridad

- El código y el token se guardan solo como hash HMAC y se comparan en tiempo constante.
- El enlace se reclama **antes** de crear nada: dos aperturas simultáneas no crean dos cuentas.
- Las llaves propias del cliente se prueban antes de guardarse, se cifran (AES-256-GCM) y solo se muestran los últimos 4; **no se admite una dirección de servidor propia** (solo los proveedores oficiales), con límite de intentos por negocio.
- La bitácora general exige una organización, así que quién aprobó o rechazó una solicitud queda en `reviewed_by` / `reviewed_at`.

## Límites conocidos

- Los límites por IP viven en memoria (se reinician con el servicio; suficiente para una sola instancia).
- Sin días de gracia al vencer la prueba; el primer cobro empieza el día del pago.
- Una cuenta creada a mano con ciclo «días», sin plan del catálogo y sin monto se trataría como prueba.
- Fish Audio sigue siendo solo del operador: con llave propia de voz se usa OpenAI.
- Solo 10 giros tienen plantilla propia; el resto usa la general.
