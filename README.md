# Sistema Omnicanal Multiagente

**CRM multiplataforma con multiagente, multiagenda y contenido multimedia. Gratis y de código abierto.**

📘 **[Ayuda: cómo instalarlo paso a paso y qué VPS recomendamos](docs/AYUDA-INSTALACION.md)**

[![CI](https://github.com/korvexiamx-cloud/sistema-omnicanal-multiagente/actions/workflows/ci.yml/badge.svg)](https://github.com/korvexiamx-cloud/sistema-omnicanal-multiagente/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**El CRM de WhatsApp open source con un agente de IA que se pone a prueba solo.**

El Sistema Omnicanal es un CRM self-hosted y gratuito para negocios que venden por WhatsApp (y por Instagram, Messenger, Telegram y correo):
bandeja en tiempo real, pipeline de ventas, un agente de IA con el conocimiento
de tu negocio y un **Laboratorio** donde clientes simulados lo evalúan antes de
que hable con clientes reales. Una instancia = un negocio, en tu propio
servidor, con tus datos.

¿Ya tienes tu propio agente? Puedes apagar el del Sistema Omnicanal y conectar el tuyo por
la [API de servicio `/api/bot/*`](#-trae-tu-propio-agente): el token de WhatsApp
nunca sale del CRM.



## ¿Para quién es?

- **Agencias de IA/automatización** que implementan CRM + agente para sus
  clientes: despliegas una instancia por cliente en su VPS, la configuras y la
  entregas con evidencia de calidad (el reporte del Laboratorio).
- **Negocios** que quieren atender WhatsApp con IA sin regalar sus datos a un
  SaaS: todo corre en tu servidor.

## Features

### 🧪 Laboratorio: el agente se prueba solo

La pieza estelar. Seis clientes simulados —el comprador decidido, el preguntón
de precios, el cliente enojado, el que pregunta lo que no sabes, el que exige
un humano y el que escribe "ke onda si benden pintura"— conversan contra tu
agente REAL en un **sandbox interno que jamás envía mensajes reales**. Un juez
LLM independiente evalúa cada conversación y te entrega:

- un **score 0–100** de qué tan listo está el agente,
- **hallazgos con evidencia** (alucinaciones, huecos del conocimiento, fallas
  de escalado, tono),
- **sugerencias aplicables con un click** al knowledge base,
- e **historial con delta**: re-corre después de cada cambio y mira si mejoraste.

Deja de "esperar que el bot funcione": mídelo.

### 💬 Bandeja de WhatsApp en tiempo real

Tres columnas (conversaciones / hilo / contacto), mensajes entrantes en ≤2
segundos sin recargar, estados enviado/entregado/leído, ventana de 24 horas
visible y bloqueada correctamente (con envío de plantilla aprobada cuando está
cerrada), respuestas del agente marcadas como IA y handoff a humano con un
click.

### 📊 Contactos y pipeline kanban

Cada persona que escribe queda registrada sola y entra al pipeline
(Nuevo → En conversación → Interesado → Cliente → Perdido, editable). Arrastra
tarjetas, busca, agrega notas, archiva. El agente puede mover leads de etapa
cuando detecta intención de compra.

### 🤖 Agente de IA con TU conocimiento

Configura nombre, tono, instrucciones y reglas de escalado; dale conocimiento
en pares pregunta/respuesta y bloques libres. Responde SOLO con lo que sabe,
agrupa ráfagas de mensajes en una respuesta, escala a humano cuando el cliente
lo pide (con detección de respaldo), cuando él lo decide o cuando algo falla.
Proveedor LLM elegible por variable de entorno: OpenAI, Anthropic (Claude) u
OpenRouter — cambias de uno a otro sin tocar código. Además, el agente puede
escuchar notas de voz (se transcriben antes de contestar) y responder también
con nota de voz, con una key de voz independiente del proveedor de chat.

### 🔌 Trae tu propio agente

Si prefieres conducir la conversación con tu propio cerebro —un microservicio
tuyo, en tu mismo servidor— apaga el agente del Sistema Omnicanal y habilita la API de
servicio con una `BOT_API_KEY`. Tu bot conversa a través del CRM, así que **el
token de WhatsApp nunca sale de aquí** y todo queda en la bandeja como
cualquier otra conversación.

| Endpoint | Para qué |
|---|---|
| `GET /api/bot/context` | Quién es la persona, su etapa, si un humano tomó la conversación y si la ventana de 24 h sigue abierta |
| `POST /api/bot/messages` | Responder. Sale por el mismo camino que el composer y queda marcado como IA |
| `GET /api/bot/profile` | El perfil del agente y el knowledge base que editaste en la app |
| `PUT /api/bot/ficha` | Guardar lo que tu bot descubre del lead (claves libres: cada negocio califica distinto) |
| `POST /api/bot/handoff` | Devolver la conversación a un humano |
| `POST /api/bot/typing` | Marcar leído y mostrar "escribiendo…" |
| `GET /api/bot/media/{id}` | Descargar un adjunto entrante sin tocar Meta |
| `POST /api/bot/reset` | Reiniciar una conversación de pruebas |

Los 409 vienen tipados (`ai_paused`, `window_closed`, `sandbox_violation`) para
que tu bot sepa si callarse, mandar plantilla o rendirse. El guion de pruebas
está en [`tests/e2e/us-bot-api.md`](tests/e2e/us-bot-api.md).

Agente de referencia: [nea-agent](https://github.com/kevinrivm/nea-agent), MIT.

### 📅 Agenda con huecos reales (opcional, apagada por defecto)

Enciéndela con `AGENDA=on` y el CRM sabe cuándo estás libre: defines tu horario
en Ajustes → Agenda y tu agente ofrece huecos concretos, reserva el que el
cliente elige y lo deja registrado junto a su conversación. Dos garantías que
no se negocian: **solo se reserva un horario que se ofreció** (nada de que el
modelo invente un martes a las 10) y **nunca se confirma una cita que no se
creó** — si el hueco se ocupó a media conversación, la respuesta trae
alternativas frescas en vez de una promesa falsa.

La cita reparte tu **enlace fijo** (la sala de siempre, sin conectar nada). Si
tu proveedor de reuniones falla, la cita **se agenda igual** con el enlace
pendiente de reintentar: un tercero caído no te cuesta la conversión. Los
conector de Zoom se retiró; Google Meet (un enlace por cita) y el enlace fijo siguen
disponibles, y el motor conserva el contrato de conectores ([`docs/adr-002-conectores-de-agenda.md`](docs/adr-002-conectores-de-agenda.md)).

### 💳 Pagos con Stripe (opcional, apagado por defecto)

El agente puede mandar un link de cobro real de Stripe dentro de la misma
conversación de WhatsApp — con el monto exacto del trato, nunca inventado.

Enciéndelo con `PAGOS=on` y conecta **tu propia** cuenta de Stripe desde
Ajustes → Pagos (secret key + el signing secret del webhook que Stripe te da
al registrar la URL): el dinero llega directo a ti, el CRM nunca lo toca.

Dos formas de que salga el link:
- **A petición**: el cliente pregunta cómo pagar y el agente lo manda con el
  monto ya capturado en el trato (o el que acaben de acordar en el chat).
- **Automático**: eliges una etapa del pipeline (p. ej. "Cotización enviada")
  y el link sale solo en cuanto un lead entra ahí, sin que nadie lo pida —
  requiere que el trato ya tenga un monto capturado; sin eso no manda nada.

Cuando el cliente paga, el webhook de Stripe (`checkout.session.completed`)
mueve el lead a la etapa "ganada" solo — sin que nadie arrastre la tarjeta a
mano, y con el ingreso ya reflejado en Reportes.

### 🛠️ Administración de clientes integrada (para quien opera varios negocios)

Si vendes o administras el CRM para varios negocios, el panel del operador ya
viene **dentro** del CRM, en `/admin` — no hay una segunda app, ni otra base de
datos, ni otro login. Solo lo ve el súper-admin de la instancia, con su misma
sesión y su 2FA (Ajustes → Seguridad):

- **Clientes**: alta, plan y cobro, suspender/reactivar, cuentas de equipo,
  topes de agentes y ubicaciones, canales, giro, quién paga la IA y la voz y con
  qué multiplicador, registrar pagos y estado de cuenta en PDF.
- **Planes** del catálogo (con los agentes de IA que incluye cada uno).
- **Solicitudes** de alta autoservicio (aprobar con enlace de un solo uso o
  rechazar) y los días de prueba.
- **Contabilidad** y **API de IA** (deudas por mes, costo real, ganancia).
- **Formato de pago**: conecta tu Stripe (llave y secreto del webhook cifrados
  en la base); los clientes pagan su plan desde «Mi plan» y el webhook
  `/api/stripe/webhook` aplica el plan, el pago y la reactivación sin duplicar.
- **Chat de clientes** (soporte) y **App de Meta**.

Una instancia dedicada a un solo negocio no lo necesita: `PLATFORM_MODE=off` lo
apaga (`/admin/*` responde 404). Guía completa:
[`docs/administracion-de-clientes.md`](docs/administracion-de-clientes.md).

### 📣 Mensajería masiva (opcional, apagada por defecto)

Manda UNA plantilla aprobada por Meta a varios contactos a la vez —
reactivar una lista fría, avisar una promoción, seguimiento en lote — sin
salir del Sistema Omnicanal ni pegar números a mano en WhatsApp Business.

Enciéndela con `MENSAJERIA_MASIVA=on` y entra a **Mensajería masiva** (solo
propietario/administrador). Ahí eliges la plantilla, el nombre de la
campaña y los destinatarios: por etapa del pipeline, a mano desde el
buscador de contactos, o ambas combinadas. Dos reglas no se negocian:

- **Opt-in real**: solo se incluye a un contacto si YA tiene una
  conversación real en el CRM — un alta manual que nunca ha escrito se
  queda fuera, sin excepción.
- **Sin gastar plantilla de más**: si un contacto te escribió hace menos de
  24 h, la campaña lo omite (verás por qué en el detalle) — contéstale
  directo desde la Bandeja, que no cuesta plantilla.

La campaña se manda secuencial, con una pausa entre cada envío para no
ráfagar la Graph API, y el progreso se ve en vivo (enviados, omitidos,
fallidos) con la opción de cancelarla a media corrida. Nada de esto reabre
la ventana de 24 h por trucos ni evade la aprobación de Meta: es el mismo
mecanismo de plantillas de siempre, aplicado a muchos contactos con un
clic en vez de uno por uno.

### 📄 Plantillas · 👥 Multi-usuario · 🔐 Self-hosted

Plantillas con varias variables `{{1}}…{{n}}` y aprobación de Meta
sincronizada; cuentas de equipo creadas por el propietario (el registro público
se cierra tras la primera organización); token de WhatsApp cifrado en reposo
(AES-256-GCM),
webhook autenticado en dos capas y cero dependencias de runtime más allá de
Meta y tu proveedor LLM opcional.

## Todo lo que hace el sistema

Un resumen completo, por área. Lo marcado como *(opcional)* se enciende con una bandera de despliegue y, apagado, no
aparece ni pide credenciales. Los detalles de cada pieza están en las secciones de arriba y en [`CLAUDE.md`](CLAUDE.md).

### 💬 Comunicación con tus clientes
- **Bandeja omnicanal en tiempo real** (SSE, sin recargar): WhatsApp (Cloud API de Meta), Instagram, Messenger, Telegram,
  correo (IMAP/SMTP) y **chat web** (widget que pegas en tu página); los canales distintos de WhatsApp se
  encienden con `CHANNELS`. Asignación de chats, traspaso a una persona,
  ventana de mensajería de cada canal visible, respuestas rápidas, macros y envío manual de productos, lugares o perfiles.
- **Notas de voz**: el sistema entiende los audios del cliente y puede responder con voz (OpenAI o Fish Audio).
- **Comentarios de Facebook e Instagram**: respuesta pública y mensaje privado, con texto fijo o con IA, y reglas
  distintas por publicación.
- **Plantillas de WhatsApp** con variables y aprobación de Meta sincronizada.
- **Mensajería masiva** *(opcional)* con opt-in real. **Publicaciones en redes** *(opcional)*, ahora o programadas.

### 🤖 Agente de IA
- **Uno o varios agentes por negocio** (según el plan), cada uno asignado a los canales que quieras.
- **Comportamiento por secciones** (identidad, tono, instrucciones, qué no hacer, cuándo pasar a una persona) y reglas
  base de seguridad siempre presentes.
- **Tu conocimiento**: preguntas y respuestas, bloques libres, PDF, páginas web, CSV y NocoDB *(opcional)*; el agente
  recibe solo los fragmentos relevantes a la pregunta.
- **Lee lo que manda el cliente sin gastar IA**: PDF, Excel, Word, fotos (con OCR) y videos.
- **Acciones reales**: ofrecer y reservar citas, mandar fichas del catálogo con foto o video, links de pago, pedir ayuda
  al dueño y registrar tickets.
- **Modo staff** (responde distinto a tu equipo: citas de hoy, cobros, tareas) y **modo clientes** (reconoce a un cliente
  registrado y le atiende con los datos de su cuenta).
- **Laboratorio** *(opcional)*: clientes simulados evalúan al agente en un sandbox que nunca envía mensajes reales.
- **Proveedor de IA elegible**: OpenAI, Anthropic u OpenRouter. O conecta tu propio cerebro por `/api/bot/*`.

### 📈 Ventas y operación
- **Contactos y pipeline** con cinco etapas fijas, prioridad automática de cada trato e historial de servicios.
- **Tareas y tickets** ligados a contactos y conversaciones.
- **Catálogo** con 20 formas de vender (productos, servicios, vehículos, inmuebles, cursos, viajes…), campos con tipo
  (fechas, montos, medidas) y varias fotos o videos por artículo.
- **Agenda** *(opcional)*: horarios por persona, ubicaciones con aforo, huecos reales, una cita activa por contacto,
  horario extra por fecha, avisos al equipo y enlace fijo o Google Meet.
- **Cobros**: links de Stripe, Mercado Pago o PayPal, y pagos manuales (efectivo, transferencia, terminal).
- **Cotizaciones, recibos y facturas en PDF**, con vigencia y envío por el chat.
- **Tarjetas de cliente frecuente** con sellos, premios y página pública para cada cliente.
- **Informes y utilidades por giro** *(opcional)*: formatos y calculadoras para 40 giros; elegir giro no cambia al agente.
- **Automatizaciones**: flujos por evento o por tiempo, con ramas «si… / si no…», macros y webhooks de salida.
- **Dashboard y reportes** con el estado de tu operación.

### 👥 Equipo y administración
- **Multi-usuario** con **roles y permisos** configurables, perfiles de equipo, chat interno con archivos y mensajes 1 a 1.
- **Bitácora de seguridad** (quién hizo qué y cuándo, con filtros y CSV) y **verificación en dos pasos**.
- **Marca por negocio** (nombre, color y logo), tema claro u oscuro y español o inglés.
- **Panel de administración integrado** en `/admin` para quien opera varios negocios: clientes, planes, cobros con
  Stripe, contabilidad, consumo de IA y chat de soporte.

### 🏗️ Arquitectura y despliegue
- **Multi-negocio o una instancia por cliente**, con el mismo código: `PLATFORM_MODE=on` aloja varios negocios; `off`
  es una instalación dedicada. Cada negocio ve solo sus datos.
- **Self-hosted**: tu servidor, tu base de datos PostgreSQL, tus datos. Docker, Coolify o docker compose con Caddy.
- **Seguridad**: secretos cifrados en reposo (AES-256-GCM), webhooks firmados e idempotentes, guardia contra SSRF,
  cabeceras de seguridad y sandbox que impide enviar mensajes reales desde pruebas.

## Ayuda: dónde instalarlo

Recomendamos un **VPS de Hostinger, plan KVM 2** (2 vCPU, 8 GB de RAM), con la plantilla **Ubuntu 24.04 with
Coolify**. La [guía de ayuda](docs/AYUDA-INSTALACION.md) explica precios, dominio, base de datos, variables,
respaldos y problemas comunes.

## Requisitos

- Un VPS con Docker (2 GB de RAM bastan) — con o sin [Coolify](https://coolify.io).
- Un dominio apuntando al VPS (Meta exige **https** para webhooks).
- Un número de WhatsApp en la Cloud API de Meta (ver [Conexión](#conexión-del-número-de-whatsapp)).
- Opcional: una API key de OpenAI, Anthropic (Claude) u
  [OpenRouter](https://openrouter.ai) para el agente y el Laboratorio.

## Instalación (~15 minutos)

### 0. Apunta tu dominio

Crea un registro **A** de `crm.tudominio.com` hacia la IP del VPS y espera a
que resuelva.

### Ruta A — Coolify guiado por IA (recomendada)

Abre tu asistente de IA (p. ej. Claude Code con el MCP de Coolify), pásale el
archivo [`INSTALL-IA.md`](INSTALL-IA.md) y responde 3 preguntas (dominio, key
de IA opcional y su proveedor, ruta). El asistente crea la base de datos y la app,
genera los secretos y verifica el healthcheck.

### Ruta B — docker compose

```bash
git clone https://github.com/korvexiamx-cloud/sistema-omnicanal-multiagente.git sistema-omnicanal-multiagente && cd sistema-omnicanal-multiagente
cp .env.example .env    # rellena: dominio + secretos (cada uno trae su comando openssl)
docker compose up -d --build
```

Caddy emite el certificado HTTPS solo. Verifica con
`https://crm.tudominio.com/api/health` → `{"ok":true}`.

### Primer arranque

1. Entra y **regístrate**: el primer registro crea tu organización y cierra el
   registro público.
2. Opcional: pulsa **"Cargar datos de demostración"** para explorar con la
   **Negocio de ejemplo** (contactos, conversaciones, pipeline, un
   knowledge base con huecos a propósito y una corrida de Laboratorio de
   ejemplo — corre el Laboratorio y mira cómo los encuentra).
3. La conexión de WhatsApp se hace después, en **Configuración → WhatsApp**.

## Conexión del número de WhatsApp

El sistema **consume** un token de la WhatsApp Cloud API — no implementa el
Embedded Signup. Hay dos formas de obtenerlo:

### Modo directo (el negocio tiene su propia app de Meta)

1. Crea una app en [developers.facebook.com](https://developers.facebook.com)
   con el producto WhatsApp y vincula tu número.
2. Crea un **usuario del sistema** (Business Settings → System users) con
   acceso a la WABA y genera un token permanente con permisos
   `whatsapp_business_messaging` y `whatsapp_business_management`.
3. En el Sistema Omnicanal: **Configuración → WhatsApp** → pega WABA ID + Phone Number ID +
   token → **Probar conexión** → Guardar.
4. En el panel de Meta (WhatsApp → Configuration → Webhook) pega la **URL del
   webhook** y el **verify token** que el sistema te muestra, y suscribe el campo
   `messages` (y `message_template_status_update` si usarás plantillas).
5. Recomendado: agrega `META_APP_SECRET` (App Secret de tu app) a las
   variables de la instancia para la verificación de firma de cada evento.

### Modo agencia (Tech Provider) — para agencias

Tu plataforma de agencia ya hace el Embedded Signup y guarda los tokens de tus
clientes; la instancia del Sistema Omnicanal del cliente solo recibe su token. El webhook
del cliente se conecta con el **override de callback por WABA**:

```text
   Meta (WABA del cliente)
        │  webhooks (override_callback_uri)
        ▼
   ┌────────────────────────────┐      ┌─────────────────────────────┐
   │  Instancia del sistema     │      │  Backend de TU agencia      │
   │  (VPS del cliente)         │      │  (Embedded Signup + tokens) │
   │  /api/webhooks/wa/<token>  │      └──────────────┬──────────────┘
   └────────────▲───────────────┘                     │
                └────── token del cliente ────────────┘
                        (pegado en el wizard)
```

**Checklist de 5 pasos (el orden importa):**

1. **Despliega la instancia primero** (Ruta A o B) — el webhook debe estar en
   línea para el paso 4.
2. **Embedded Signup en TU plataforma**: el cliente conecta su número en tu
   onboarding y tu backend guarda su token (intercambio de código → token).
3. **Pega las credenciales en el wizard** de la instancia (WABA ID, Phone
   Number ID, token) → **Probar conexión** → **GUARDAR**. Este paso va ANTES
   del override: el webhook enruta cada mensaje por el Phone Number ID
   **guardado** — sin conexión guardada, el handshake del paso 4 pasa igual,
   pero los mensajes que lleguen se descartan en silencio.
4. **Configura el override del callback a nivel WABA** hacia la instancia:

   ```http
   POST https://graph.facebook.com/v25.0/{WABA_ID_DEL_CLIENTE}/subscribed_apps
   Authorization: Bearer {TOKEN_DEL_CLIENTE}
   Content-Type: application/json

   {
     "override_callback_uri": "https://crm.cliente.com/api/webhooks/wa/{VERIFY_TOKEN}",
     "verify_token": "{VERIFY_TOKEN}"
   }
   ```

   La URL y el verify token exactos están en **Configuración → WhatsApp** de la
   instancia. Meta hace el handshake en ese momento (la URI debe responder, si
   no devuelve 422).
5. **Registra el número** en la Cloud API si aún no lo está
   (`POST /{PHONE_NUMBER_ID}/register`) y manda un mensaje de prueba al número:
   debe aparecer en la bandeja en uno o dos segundos. Los mensajes del cliente
   llegan directo a SU instancia, no a tu backend.

> ⚠️ **Seguridad**: la URL del webhook contiene el verify token como segmento
> secreto — trátala como una contraseña (no la publiques ni la mandes por
> canales inseguros). En modo directo puedes añadir la capa extra de firma con
> `META_APP_SECRET`.
>
> ℹ️ **Limitación conocida de Meta**: los eventos de estado de PLANTILLAS
> (`message_template_status_update`) no siguen el override de callback — van a
> la app dueña. Por eso el sistema también **sincroniza plantillas por la API de
> Graph** (botón "Sincronizar" en Configuración → Plantillas), así el modo
> agencia ve las aprobaciones igual.

## Canales opcionales: Instagram, Messenger y Telegram

WhatsApp es el canal por el que existe el sistema y siempre está encendido. Los
demás viajan en el mismo código, **apagados por defecto** ([ADR-001](docs/adr-001-canales-opcionales.md)):
una instancia que no los usa no ve pantallas, webhooks ni variables suyas.
Se encienden con una variable de despliegue:

```bash
CHANNELS=whatsapp,instagram,messenger,telegram,email   # los que quieras; whatsapp siempre va
```

Con más de un canal encendido, la Bandeja enseña el distintivo de cada
conversación y permite filtrar por canal. El contacto, el pipeline, la ficha
y el agente son los mismos: un lead es un lead, escriba por donde escriba.

### Messenger (página de Facebook)

Los mensajes entran directo por la Graph API de Meta (no hay intermediarios).

1. En [developers.facebook.com](https://developers.facebook.com) usa la app de
   Meta con el producto **Messenger** y genera el **token de acceso de la
   página** con el permiso `pages_messaging`. Anota el **ID de la página**
   (o conéctala con *Continuar con Facebook* en **Configuración → Messenger**).
2. En el Sistema Omnicanal, **Configuración → Messenger**: pega el ID y el token y pulsa
   *Probar y guardar*.
3. En la app de Meta, **Messenger → Webhooks**: objeto `page`, campo
   `messages`, esa URL de callback y el token de verificación que enseña la
   pantalla. Suscribe la página a la app.

Desde ese momento, lo que la gente le escribe a la página entra a la bandeja
como `Messenger`, con el nombre de su perfil, y lo que respondas desde el Sistema Omnicanal
(tú o el agente) llega a su chat. Fuera de la ventana de 24 h la respuesta sale
con la etiqueta `HUMAN_AGENT` de Meta (hasta 7 días); no hay plantillas.
Hoy el canal es de texto: los adjuntos que te manden se ven como
«📎 Imagen» para que sepas que llegaron, y los adjuntos salientes no están.

Sin App Review, la página solo recibe mensajes de cuentas con un rol en la
app; para atender al público hay que aprobar `pages_messaging`.

### Instagram (DMs del perfil profesional)

Mismo modelo: directo con Meta (Instagram Login / Graph API). La
conexión se guarda por la API de ajustes (`PUT /api/settings/instagram`) y el
webhook vive en `/api/webhooks/ig/<token>`. El detalle está en
[`specs/014-canal-instagram`](specs/014-canal-instagram/spec.md).

### Telegram

El más simple de los tres: sin OAuth, sin dos fuentes, sin dashboard donde
pegar nada a mano.

1. Habla con [@BotFather](https://t.me/BotFather) en Telegram, mándale
   `/newbot` y sigue sus pasos. Te da un **token** (`123456789:AA...`).
2. En el Sistema Omnicanal, **Configuración → Telegram**: pega el token y pulsa *Conectar
   bot*. El CRM valida el token contra Telegram (`getMe`) y registra su
   propio webhook (`setWebhook`) en el mismo paso — no hay URL que copiar a
   mano ni webhook que dar de alta en otro lado.

Desde ese momento, quien le escriba al bot entra a la bandeja como
`Telegram`, con su nombre de perfil o `@usuario`. Sin ventana de 24 horas ni
plantillas: a diferencia de WhatsApp/Instagram/Messenger, un bot de Telegram
le puede escribir a quien ya le escribió, sin límite de tiempo. Hoy el canal
es de texto (igual que Instagram/Messenger).

## Configuración de la IA

**Recomendado (multi-tenant):** cada organización conecta su propia API key
desde **Ajustes → IA** dentro de la app — proveedor, key, modelo y (opcional)
modelo del juez del Laboratorio. Se guarda cifrada y por organización: si
manejas varios negocios en la misma instancia, cada uno trae y paga sus
propios tokens, sin que nadie vea la key de otro.

**Alternativa (una sola instancia = un solo negocio):** en las variables de
la instancia, elige proveedor con `AI_PROVIDER` — cambiar de OpenAI a Claude
(o a cualquier modelo vía OpenRouter) es solo cambiar estas variables, sin
tocar código. Sirve como *fallback*: cualquier organización que no haya
conectado su propia key en Ajustes → IA usa esto.

```bash
AI_PROVIDER=openai              # openai | anthropic | openrouter
AI_API_KEY=sk-...
AI_MODEL=gpt-4o-mini            # openai: gpt-4o-mini, gpt-4o…
                                 # anthropic: claude-sonnet-4-5, claude-haiku-4-5…
                                 # openrouter: anthropic/claude-sonnet-4.5, etc.
AI_JUDGE_MODEL=                 # opcional: modelo distinto para el juez del Laboratorio
AI_BASE_URL=                    # opcional: solo si usas un endpoint propio/compatible
```

Si ya tenías `OPENROUTER_API_TOKEN` configurado de antes, la instancia sigue
funcionando exactamente igual sin tocar nada (se asume `AI_PROVIDER=openrouter`
con la URL de siempre) — no hace falta migrar.

Sin ninguna key, todo lo demás funciona; Agente y Laboratorio muestran cómo
activarlos. Después configura el comportamiento y el conocimiento en la
pestaña **Agente** y corre el **Laboratorio** antes de encender el agente con
clientes reales.

### 🎙️ Voz: escuchar y responder con audio (opcional)

Independiente del proveedor de arriba — Claude/OpenRouter no ofrecen
transcripción ni síntesis de voz propias, así que esta parte siempre habla
con la API de OpenAI (Whisper + TTS), aunque el agente conteste con Claude:

```bash
AUDIO_API_KEY=sk-...            # key de OpenAI, dedicada a voz (fallback de instancia)
AUDIO_TTS_MODEL=tts-1           # opcional: modelo de voz por defecto (tts-1, tts-1-hd, gpt-4o-mini-tts)
AUDIO_TTS_VOICE=alloy           # opcional: voz por defecto
AI_VOICE_REPLIES=on             # opcional: responder también con nota de voz, por defecto de instancia
```

Sin `AUDIO_API_KEY`, las notas de voz que manden los clientes se guardan igual
en la bandeja (se escuchan ahí), pero el agente las trata como cualquier
adjunto no soportado: no las transcribe ni responde con audio.

Estas variables son solo el **fallback de instancia**. Cada negocio puede
decidir lo suyo desde Ajustes → IA → Notas de voz: encender/apagar la
respuesta hablada explícitamente (sin importar `AI_VOICE_REPLIES`) y elegir su
propio modelo y voz de TTS de OpenAI — sin tocar variables de entorno.

## Cumplimiento con las políticas de Meta

1. **Opt-in**: escribe solo a personas que iniciaron la conversación o
   aceptaron recibir mensajes; el sistema respeta la ventana de 24 h y bloquea el
   texto libre fuera de ella.
2. **Plantillas aprobadas** para reabrir conversaciones: nada de trucos para
   saltarse la aprobación de Meta.
3. **El Laboratorio es 100 % interno**: los clientes simulados jamás tocan la
   API de WhatsApp (bloqueado por diseño y verificado con tests).
4. **Sin spam**: la Mensajería masiva es opcional (`MENSAJERIA_MASIVA`,
   apagada por defecto), usa siempre plantillas aprobadas por Meta y solo
   incluye contactos que ya escribieron antes — nunca listas frías compradas
   ni contactos que nunca abrieron una conversación.
5. **Datos del cliente en su servidor**: cada negocio aloja su instancia; el
   token va cifrado en reposo y los webhooks se validan por URL secreta y
   firma opcional.

## FAQ de errores comunes

**El webhook no se verifica en Meta** — El dominio aún no resuelve, no es
https, o pegaste mal la URL/verify token. Cópialos exactos de Configuración →
WhatsApp.

**El webhook verificó bien pero no llegan mensajes** — Casi siempre: la
conexión no está GUARDADA en el wizard (el handshake no la necesita, la
ingesta sí — enruta por el Phone Number ID guardado). Entra a Configuración →
WhatsApp, guarda la conexión y reenvía un mensaje. Los logs de la instancia
muestran una advertencia con el Phone Number ID desconocido.

**Llegan mensajes pero no salen** — Revisa el estado de la conexión en
Configuración → WhatsApp. Si dice "reconectar", el token expiró: pega uno
nuevo. En modo directo usa un token de usuario del sistema (no expira).

**Error 131030 al enviar** — El número destino no está en la lista de
permitidos (números de prueba de Meta) o el formato es inválido. El sistema ya
normaliza los números de México (521 → 52).

**El agente no responde** — ¿Token de IA configurado? ¿Toggle global
encendido? ¿La conversación tiene la IA activa y sin handoff? ¿Ventana de 24 h
abierta? Revisa también los logs de la instancia.

**`ENCRYPTION_KEY` inválida al arrancar** — Debe ser exactamente 32 bytes en
base64 (44 caracteres): `openssl rand -base64 32`.

**La app arranca pero /api/health falla** — La base de datos no está lista o
`DATABASE_URL` apunta mal; revisa los logs (`docker compose logs app`).

**Olvidé mi contraseña y no puedo entrar** — El sistema no manda correos (sería una
dependencia externa) y el registro público se cierra con la primera
organización, así que no hay flujo de "olvidé mi contraseña". La salida es
reescribir el hash en la base:

```bash
NEW_PASSWORD='tu-contraseña-nueva' node scripts/reset-password.mjs tu@correo.com
```

El script **no toca la base**: te imprime el `UPDATE` para que lo pegues tú en
la consola de Postgres. Corre desde tu máquina, con el repo clonado y
`pnpm install` hecho — la contraseña nueva nunca sale de ahí. Va por variable de
entorno y no por argumento porque un argumento queda en el historial del shell
y se ve en `ps`.

Debe responder `UPDATE 1`. Si responde `UPDATE 0`, el correo no coincide;
míralos con `SELECT email FROM "user";`.

## Versiones

La versión que está corriendo se ve **abajo en la barra lateral** (`v1.1.0 ·
8e62d0b`) y en el healthcheck, para poder confirmar un despliegue con un
`curl` sin abrir la app:

```bash
curl -s https://crm.tudominio.com/api/health
# {"ok":true,"version":"1.1.0","commit":"8e62d0b"}
```

Los dos valores se congelan al **construir**, así que no pueden mentir en
tiempo de ejecución. El commit lo inyecta Coolify solo; con docker compose se
pasa con `--build-arg SOURCE_COMMIT=$(git rev-parse HEAD)`, y si falta se ve
solo la versión.

SemVer sobre lo que le importa a quien opera una instancia:

| | Cuándo sube |
|---|---|
| **Mayor** (`2.0.0`) | Hay que hacer algo a mano para actualizar: cambiar una variable de entorno, migrar datos, reconectar algo. |
| **Menor** (`1.2.0`) | Funciones nuevas. Actualizar es redesplegar. |
| **Parche** (`1.1.1`) | Arreglos y ajustes. Actualizar es redesplegar. |

La versión vive en `package.json` y se sube en el PR que publica el cambio.

## Roadmap

- Multimedia completa en la bandeja (hoy: indicador de tipo).
- Personas configurables del Laboratorio y comparativas entre corridas.
- Borrado de plantillas desde la app.
- Analytics de conversación y plantillas.
- Mensajería masiva: seguimiento por lote (recordar 3 días después a quien no respondió).

### Antes fuera de alcance, ahora detrás de una bandera

**El motor de agendamiento ya está en el core**, apagado por defecto. Aquí
decía que quedaba fuera a propósito, con dos razones. Las dos eran buenas y
las dos cambiaron; se dejan escritas porque el porqué importa más que la
conclusión:

- *"Son mil líneas y una dependencia de fechas en un proyecto cuyo argumento es
  ser ligero."* — Cierto, y por eso vive detrás de `AGENDA`: una instancia que
  no agenda no ve pantallas, ni rutas, ni una instrucción de agendar en el
  prompt de su agente, ni se le pide una sola credencial. El peso lo paga quien
  la enciende. Lo de la dependencia de fechas ya no aplica: el motor no agregó
  ninguna (la aritmética de zonas usa `Intl` de la plataforma).
- *"El estado de qué huecos se ofrecieron pertenece a la conversación, o sea al
  agente, no al CRM."* — Pertenecía al agente mientras el CRM no ofreciera la
  garantía. Al ofrecerla, es el CRM quien tiene que poder probarla: con la
  memoria del lado del cliente, cualquier cerebro conectado por `/api/bot/*`
  podría reservar un horario que jamás se ofreció y el CRM lo aceptaría. Ahora
  la regla es inviolable por construcción y vale igual para el agente incluido,
  para tu bot y para el que venga.

Lo que sigue fuera, y a propósito: **leer calendarios externos** para descontar
disponibilidad. El motor calcula con lo suyo y los compromisos de fuera se
reflejan con bloqueos manuales; meter al proveedor en ese camino acoplaría su
latencia y sus caídas a la pantalla que más se usa.

## Stack

Next.js 15 (App Router) + React 19 · TypeScript estricto · PostgreSQL +
Drizzle ORM · Better Auth · Tailwind CSS · SSE (sin WebSockets) · Docker
multi-stage con migraciones al arranque. Diseñado para que una agencia lo
modifique con un asistente de IA: specs y decisiones de diseño en
[`specs/`](specs/), guía de modificación en [`CLAUDE.md`](CLAUDE.md).

## Licencia

El Sistema Omnicanal es **software libre y de código abierto** bajo la [licencia MIT](LICENSE): gratis, sin cuotas por usuario ni
por instalación, y sin que tengas que pedir permiso a nadie.

**Puedes**
- usarlo en tu negocio o en el de tus clientes, también con fines comerciales;
- instalarlo para otros y cobrar por implementarlo, configurarlo o darle soporte;
- modificarlo, adaptarlo a tu marca y mantener tus cambios en privado;
- distribuirlo o publicarlo, con o sin modificaciones.

**Solo te pedimos**
- conservar el aviso de copyright y el texto de la licencia en las copias o partes sustanciales que distribuyas.

**Ten presente**
- El software se entrega «tal cual», **sin garantía** de ningún tipo (así lo dice la licencia MIT).
- WhatsApp, Instagram, Messenger, Stripe, OpenAI, Anthropic y demás servicios que conectes son de sus respectivos
  dueños y tienen sus propios términos; usarlos es responsabilidad de quien los configura.
- Las dependencias de terceros conservan sus propias licencias.
- Si envías una contribución, se entiende que la ofreces bajo esta misma licencia.

Si te sirve, una ⭐ al repo ayuda a que más gente lo encuentre.

## Apoya el proyecto

El sistema es gratis. Si te ahorra trabajo, puedes apoyar su mantenimiento con una aportación voluntaria por
transferencia (SPEI, desde México):

- **CLABE:** 012 180 01584177354 1
- **Beneficiario:** KORVEX IA MX
- **Banco:** BBVA
- **Concepto:** Apoyo Sistema Omnicanal

Es una aportación voluntaria: no es un donativo deducible de impuestos ni se emite comprobante fiscal de donativo.

## Créditos

Mantenido por Mario Mendoza. Parte del código viene del proyecto MIT de Kevin Belier; su aviso de
copyright se conserva en [LICENSE](LICENSE). Los patrones de producción (webhook firmado, ingesta idempotente,
cifrado de tokens) vienen de un proyecto de referencia privado en producción, portados y simplificados para este repo.
