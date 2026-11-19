# el operador como Proveedor de Tecnología de Meta

Con esto tus clientes conectan WhatsApp, Messenger e Instagram con un clic,
sin crear apps ni pegar tokens. Cada instancia usa SU app de Meta: si revendes
el operador, cada proveedor pega los datos de la suya en `/admin/meta`.

## 1. Requisitos (una vez, en developers.facebook.com)

- Una app de tipo **Business**, con el negocio verificado y el estado
  **Tech Provider** aprobado.
- Productos agregados: **WhatsApp**, **Messenger**, **Instagram**
  y **Facebook Login for Business**.
- Permisos aprobados en App Review: `whatsapp_business_management`,
  `whatsapp_business_messaging`, `pages_messaging`, `pages_show_list`,
  `instagram_business_basic`, `instagram_business_manage_messages`.
- App en modo **Live**. En modo desarrollo solo conectan admins y testers.

## 2. Crear las configuraciones de inicio de sesión

En Meta → Facebook Login for Business → Configuraciones:

- **WhatsApp Embedded Signup:** plantilla de WhatsApp. Guarda el
  *Configuration ID*.
- **Messenger (opcional):** con `pages_show_list` y `pages_messaging`. Guarda su
  *Configuration ID*.

## 3. Desplegar el operador

Variables mínimas: `APP_BASE_URL` (https del dominio), `DATABASE_URL`,
`BETTER_AUTH_SECRET`, `ENCRYPTION_KEY` (32 bytes en base64),
`META_WEBHOOK_VERIFY_TOKEN` y `SUPERADMIN_EMAILS` (tu correo).

## 4. Pegar los datos de la app

Entra a **`/admin/meta`** (menú "App de Meta") y captura:

| Campo | Dónde sale |
|---|---|
| App ID / App Secret | Configuración → Básica |
| WhatsApp Configuration ID | Facebook Login for Business |
| Facebook Login Configuration ID | Opcional (Messenger) |
| Instagram App ID / Secret | Instagram → Configuración de la API (si usas Instagram Login) |

Los secretos se guardan cifrados y no se vuelven a mostrar. Las variables de
entorno `FACEBOOK_*`, `INSTAGRAM_*`, `WHATSAPP_*` y `META_APP_SECRET` siguen
funcionando como respaldo; lo guardado en la página gana.

## 5. Configurar Meta con lo que muestra la página

En `/admin/meta`, al final, están las URLs para copiar:

- **Webhooks** de WhatsApp, Messenger e Instagram, con el mismo verify token.
  Suscribe `messages` (WhatsApp) y `messages` + `messaging_postbacks`
  (Messenger e Instagram).
- **App Domains** y **Allowed Domains for the JavaScript SDK:** el dominio de la
  instancia.
- **Valid OAuth Redirect URIs:** `/api/oauth/facebook/callback` y
  `/api/oauth/instagram/callback` sobre ese dominio.
- Activa **Login with the JavaScript SDK**.

## 6. Probar

Con tu usuario: Ajustes → WhatsApp → **Conectar WhatsApp con Meta**. Después
Ajustes → Messenger / Instagram → **Continuar con Facebook / Instagram**.
Manda un mensaje al canal y confirma que llega al inbox.

## Problemas comunes

- **No aparece el botón de WhatsApp:** falta App ID, App Secret o Configuration
  ID en `/admin/meta`.
- **"Domain not allowed" al abrir el registro:** falta el dominio en *Allowed
  Domains for the JavaScript SDK*.
- **Conecta pero no llegan mensajes:** el webhook no está suscrito al campo
  correcto, o la URL/verify token no coinciden.
- **Firma del webhook rechazada (401):** el App Secret guardado no es el de la
  app que envía los webhooks.
