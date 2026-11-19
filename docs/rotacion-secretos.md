# Rotación de secretos

Guía de qué hacer cuando hay que cambiar un secreto de la instancia — ya sea
por rutina (buena práctica cada cierto tiempo) o porque uno se filtró (rotación
de emergencia). No hay automatización para esto: es un procedimiento manual,
a propósito, porque cada secreto tiene un radio de impacto distinto y algunos
requieren migrar datos ya cifrados en la base.

## Clasificación por riesgo al rotar

| Secreto | Dónde vive | Qué pasa si lo cambias sin más | Riesgo |
|---|---|---|---|
| `POSTGRES_PASSWORD` | Variable de instancia | Nada se rompe si cambias el usuario de Postgres a la vez (ver abajo) | Bajo |
| `META_WEBHOOK_VERIFY_TOKEN` | Variable de instancia | Meta deja de poder verificar el webhook hasta que reconfigures la URL en su panel | Medio |
| `BOT_API_KEY` | Variable de instancia | Tu bot externo (si usas `/api/bot/*`) deja de poder autenticarse hasta que actualices su config | Medio |
| `BETTER_AUTH_SECRET` | Variable de instancia | **Todas las sesiones activas se invalidan** (todo el mundo tiene que volver a iniciar sesión) | Medio-alto |
| `ENCRYPTION_KEY` | Variable de instancia | **Rompe el descifrado de TODOS los tokens ya guardados** (WhatsApp, Instagram, Messenger, Telegram, Stripe, IA, audio, NocoDB) si no migras los datos primero | **Alto — requiere script, ver abajo** |

Regla general: si el secreto solo se usa para validar algo que llega de afuera
(firma de webhook, API key de tu propio bot), rotarlo es "cambiar la variable
+ avisar al otro lado". Si el secreto es una **llave de cifrado** que ya se
usó para guardar datos, rotarlo sin migrar esos datos los deja ilegibles para
siempre — no hay forma de recuperarlos sin la llave vieja.

## Rotación simple (webhook token, BOT_API_KEY)

1. Genera el valor nuevo: `openssl rand -base64 32` (o `-hex 32`, según el
   secreto — sigue el comentario de `.env.example`).
2. Actualiza la variable en Coolify (Configuration → Environment Variables) o
   en tu `.env` si usas Ruta B.
3. Redeploy.
4. Si es `META_WEBHOOK_VERIFY_TOKEN`: la URL del webhook cambia (el token es
   parte de la URL). Tienes que volver a pegarla en Meta → WhatsApp →
   Configuration → Webhook, con el nuevo valor.
5. Si es `BOT_API_KEY`: actualiza la configuración de tu bot externo con la
   nueva key antes o al mismo tiempo del redeploy, o `/api/bot/*` le
   responderá 401 hasta que lo hagas.

## Rotación de `BETTER_AUTH_SECRET`

1. Genera el valor nuevo: `openssl rand -base64 32`.
2. Actualízalo en Coolify y redeploy.
3. Avisa al equipo: **todos** van a tener que volver a iniciar sesión (las
   sesiones firmadas con el secreto viejo dejan de ser válidas). Esto incluye
   2FA — no borra la configuración de TOTP de nadie, solo cierra sesiones.

Solo rótalo si sospechas que se filtró (ej. quedó expuesto en un log, en un
repositorio, o alguien con acceso al servidor que ya no debería tenerlo).

## Rotación de `ENCRYPTION_KEY` (la delicada)

Esta es la única que toca datos ya guardados. El cifrado (`src/lib/crypto/index.ts`)
usa AES-256-GCM: cada secreto vive en 3 columnas — `*_cipher`, `*_iv`, `*_tag` —
y **todas** dependen de la misma `ENCRYPTION_KEY` de la instancia. Hoy son 9
tablas con columnas cifradas:

`meta_credentials`, `platform_setting`, `instagram_credentials`,
`messenger_credentials`, `telegram_credentials`, `kb_nocodb_source`,
`stripe_credentials`, `ai_credentials`, `audio_credentials`.

Cambiar la variable sin más deja cada fila de esas tablas ilegible: el CRM
seguiría arrancando, pero cada vez que intente usar un token guardado
(mandar un WhatsApp, leer un DM de Instagram, cobrar con Stripe, llamar a tu
proveedor de IA…) tronaría con "dato manipulado o clave incorrecta" — el
mismo error que dispara un tag de GCM que no coincide.

### Procedimiento seguro

1. **Antes que nada, respaldo manual.** Aunque ya haya backups automáticos
   (ver `docs/backups`, si existe, o el schedule de Coolify), corre uno
   fresco de la base justo antes de tocar esto. Es la operación de mayor
   riesgo de este documento.
2. Genera la llave nueva: `openssl rand -base64 32`.
3. Corre el script de migración con AMBAS llaves (la vieja sigue en
   `ENCRYPTION_KEY` de la instancia — no la cambies todavía):

   ```bash
   OLD_ENCRYPTION_KEY='clave-vieja-en-base64' \
   NEW_ENCRYPTION_KEY='clave-nueva-en-base64' \
   DATABASE_URL='postgresql://...' \
   node scripts/rotate-encryption-key.mjs
   ```

   Por defecto corre en modo **dry-run**: descifra cada fila con la llave
   vieja, re-cifra con la nueva, y te dice cuántas filas de cada tabla se
   migrarían — pero no escribe nada. Añade `--apply` para que sí escriba,
   dentro de una transacción (si algo falla a la mitad, no queda nada a
   medias).
4. Solo después de que el script confirme éxito, actualiza `ENCRYPTION_KEY`
   en Coolify con el valor nuevo y redeploy.
5. Prueba un envío real por cada canal conectado (WhatsApp mínimo) antes de
   dar por cerrada la rotación.

### Cuándo hacerlo

- **Rutina**: no hay una cadencia obligatoria para esta llave en particular —
  a diferencia de una contraseña, no se "gasta" con el uso. Rotarla sin razón
  concreta agrega riesgo (el paso 3 es una migración de datos en producción)
  sin un beneficio claro.
- **Emergencia**: si el valor de `ENCRYPTION_KEY` se filtró de verdad (ej.
  quedó en un log, en una captura de pantalla compartida, en un repo por
  error) — ahí sí, cuanto antes.

## Registro de rotaciones

No existe todavía una bitácora de "cuándo se rotó cada secreto por última
vez". Si vas a adoptar esta guía en serio, vale la pena anotar aquí abajo cada
vez que rotes algo, aunque sea a mano:

| Secreto | Fecha | Motivo | Quién |
|---|---|---|---|
| — | — | — | — |
