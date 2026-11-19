# Publicaciones — guía para la revisión de Meta (App Review)

Pantalla: **Comunicación → Publicaciones** (`/comunicacion/publicaciones`).

## Permisos que usa cada función

| Función | API de Meta | Permiso a solicitar |
|---|---|---|
| Facebook: texto / foto / video | `POST /{page}/feed`, `/photos`, `/videos` | `pages_manage_posts`, `pages_read_engagement` |
| Facebook: historias | `/{page}/photo_stories`, `/video_stories` | `pages_manage_posts` |
| Instagram: foto / reel | `POST /{ig}/media` + `/media_publish` (Instagram Login) | `instagram_business_content_publish` |
| Instagram: historias | igual, `media_type=STORIES` | `instagram_business_content_publish` |

- Instagram: el scope ya va en `src/lib/meta/oauth.ts`. Quien ya tenía Instagram conectado debe **reconectar** para otorgarlo.
- Facebook: el scope sale de la **Configuration de Facebook Login for Business**. Agrega `pages_manage_posts` y `pages_read_engagement` a esa configuración en el panel de la app (el código no lo fuerza) y reconecta la página.
- Estado de WhatsApp: Meta no ofrece API para publicarlo; no está incluido.

## Guion del video (screencast)

1. Entra al CRM con un usuario propietario/admin y muestra Ajustes → Canales con Facebook e Instagram conectados mediante el login de Meta (se ve la pantalla de permisos, incluido el de publicar).
2. Ve a Comunicación → Publicaciones.
3. Facebook: elige «Facebook · publicación», escribe un texto, sube una foto, pulsa **Publicar**. Muestra el estado «Publicada» y abre el enlace «Ver» para enseñar el post en la página.
4. Instagram: elige «Instagram · publicación o reel», sube un video MP4, publica. Muestra el estado y el enlace.
5. Historias: repite con «historia» de Facebook e Instagram.
6. Opcional: marca **Programar**, deja una publicación para dentro de unos minutos y enséñala saliendo.
7. Narra en cada paso qué permiso se está usando y por qué (el negocio publica en su propia página/cuenta, nunca en la de terceros).

## Requisitos técnicos

- La función está detrás de `PUBLICACIONES=on` (apagada = «Pronto» para clientes). Enciéndela solo en tu instancia para grabar.
- Los archivos los descarga Meta desde una URL firmada de 1 hora (`/api/public/media/<id>?token=…`): `APP_BASE_URL` debe ser público (HTTPS).
- Foto JPG/PNG ≤ 8 MB; video MP4/MOV (H.264/AAC) ≤ 300 MB. Instagram exige además relaciones de aspecto y duraciones propias (reels 3 s–15 min, historias ≤ 60 s).
- Solo se publica con Facebook/Instagram conectados **directo con Meta**.
- Mientras la app esté en modo desarrollo, publicar solo funciona con cuentas que tengan rol en la app (probador/desarrollador): úsalas para grabar el video.
