# Ayuda: cómo instalar el Sistema Omnicanal

Guía paso a paso para dejarlo funcionando en tu propio servidor, aunque no seas programador.

## 1. Qué necesitas

| Necesitas | Para qué | ¿Obligatorio? |
|---|---|---|
| Un VPS (servidor virtual) | Donde vive el sistema | Sí |
| Un dominio, por ejemplo `crm.tunegocio.com` | Meta exige `https` para WhatsApp | Sí |
| Una cuenta de Meta para desarrolladores y un número de WhatsApp | Conectar la Cloud API | Para usar WhatsApp |
| Una API key de OpenAI, Anthropic u OpenRouter | El agente de IA | No (el resto funciona sin ella) |

## 2. Qué VPS recomendamos

Recomendamos **Hostinger VPS, plan KVM 2**, con la plantilla **Ubuntu 24.04 con Coolify**. Sus 8 GB de RAM dan
margen para construir la aplicación, la base de datos y el panel en el mismo servidor.

Precios publicados en [hostinger.com/mx/servidor-vps](https://www.hostinger.com/mx/servidor-vps) el **29 de noviembre de
2026**, en pesos mexicanos, contratando **24 meses pagados por adelantado**:

| Plan | vCPU | RAM | Disco NVMe | Promoción al mes | Renovación al mes | ¿Para quién? |
|---|---|---|---|---|---|---|
| KVM 1 | 1 | 4 GB | 50 GB | $104.99 | $210.99 | Pruebas. Coolify pide al menos 2 núcleos |
| **KVM 2** | **2** | **8 GB** | **100 GB** | **$150.99** | **$273.99** | **Recomendado para un negocio** |
| KVM 4 | 4 | 16 GB | 200 GB | $210.99 | $525.99 | Agencias o varios negocios |

Las promociones cambian: revisa el precio final antes de pagar. También sirve cualquier otro proveedor que te dé un
servidor Linux con Docker.

[Coolify](https://coolify.io) es un panel gratuito (si lo instalas en tu servidor) para desplegar aplicaciones con
HTTPS automático. Pide como mínimo 2 núcleos, 2 GB de RAM y 10 GB de disco libre
([requisitos](https://coolify.io/docs/start-with-self-hosted)).

## 3. Contrata el servidor y apunta tu dominio

1. Contrata el VPS y, al configurarlo, elige la plantilla **Ubuntu 24.04 with Coolify**
   ([guía de Hostinger](https://www.hostinger.com/support/9615197-how-to-use-the-coolify-vps-template)).
   Si tu proveedor no la tiene, instala Ubuntu 24.04 y ejecuta como `root`:

   ```bash
   curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
   ```

2. Anota la **IP** del servidor.
3. En el panel DNS de tu dominio crea un registro **A**: nombre `crm`, valor la IP del servidor. Puede tardar unos
   minutos en propagarse.

## 4. Entra a Coolify

1. Abre `http://IP-DE-TU-SERVIDOR:8000` (algunas plantillas usan el puerto `3000`).
2. **Crea tu cuenta de administrador de inmediato**: quien llegue primero a esa pantalla controla el servidor.
3. Elige **localhost** como servidor.
4. En el firewall deja abiertos los puertos `22`, `80` y `443`. El `8000`, `6001` y `6002` se usan para el panel;
   ciérralos cuando ya entres al panel con su propio dominio
   ([detalle](https://coolify.io/docs/core/infrastructure/servers/firewall)).

## 5. Crea la base de datos

En tu proyecto de Coolify: **New resource → PostgreSQL 16**. Usa `crm` como nombre de la base, iníciala y copia la
**URL interna** de conexión.

## 6. Crea la aplicación

1. **New resource → Public repository** y pega:

   ```text
   https://github.com/korvexiamx-cloud/sistema-omnicanal-multiagente
   ```

2. Rama `main`, **Build pack: Dockerfile**, puerto expuesto `3000`.
3. Dominio: `https://crm.tunegocio.com`.
4. En **Persistent Storage** agrega un volumen montado en `/data/media`. Sin él, **los archivos y fotos se pierden en
   cada actualización**.

## 7. Variables de entorno

Genera los secretos en la terminal del servidor:

```bash
openssl rand -base64 32   # BETTER_AUTH_SECRET
openssl rand -base64 32   # ENCRYPTION_KEY
openssl rand -hex 32      # META_WEBHOOK_VERIFY_TOKEN
```

Captúralas en la aplicación, pestaña **Environment Variables**:

```bash
APP_BASE_URL=https://crm.tunegocio.com
DATABASE_URL=pega-aqui-la-URL-interna-de-PostgreSQL
BETTER_AUTH_SECRET=...
ENCRYPTION_KEY=...
META_WEBHOOK_VERIFY_TOKEN=...
META_GRAPH_API_VERSION=v25.0
MEDIA_DIR=/data/media

# Funciones opcionales: agrega solo las que quieras usar
CHANNELS=whatsapp,instagram,messenger,telegram,email,webchat
AGENDA=on
CATALOGO=on
PAGOS=on
```

> **Guarda `ENCRYPTION_KEY` en un lugar seguro.** Si la pierdes o la cambias, las credenciales guardadas ya no se
> pueden descifrar.

La lista completa, explicada, está en [`.env.example`](../.env.example). La IA se puede conectar después desde la app,
en **Ajustes → IA**.

## 8. Despliega y estrena

1. Pulsa **Deploy**. La primera vez tarda varios minutos; la base de datos se prepara sola.
2. Abre `https://crm.tunegocio.com/api/health`. Debe responder `"ok":true`.
3. Entra a tu dominio y **regístrate enseguida**: la primera cuenta es la administradora y después el registro público
   se cierra.
4. Conecta WhatsApp en **Configuración → WhatsApp**
   ([pasos](../README.md#conexión-del-número-de-whatsapp)).

## 9. Sin Coolify: Docker Compose

En un VPS con Ubuntu (no lo combines con Coolify: ambos usan los puertos 80 y 443):

```bash
curl -fsSL https://get.docker.com | sh
git clone https://github.com/korvexiamx-cloud/sistema-omnicanal-multiagente.git
cd sistema-omnicanal-multiagente
cp .env.example .env
nano .env                      # pon tu dominio y los secretos
docker compose up -d --build
```

Solo llegan a la aplicación las variables que aparecen en `docker-compose.yml`. Si activas una función que no está en
esa lista, agrégala también ahí, dentro de `environment`.

## 10. Respaldos y actualizaciones

- En Coolify programa un **respaldo diario** de PostgreSQL y respalda también el volumen `/data/media`, de preferencia
  a un almacenamiento fuera del servidor.
- Para actualizar: haz un respaldo y pulsa **Redeploy**.

## 11. Problemas comunes

| Problema | Qué revisar |
|---|---|
| La app no arranca | Los registros (logs): casi siempre falta una variable o `DATABASE_URL` está mal |
| Error de `ENCRYPTION_KEY` | Debe tener 44 caracteres: genera otra con `openssl rand -base64 32` |
| No hay certificado `https` | El registro A todavía no apunta al servidor o los puertos 80 y 443 están cerrados |
| Meta no verifica el webhook | Copia exactos la URL y el token de **Configuración → WhatsApp** |
| La construcción se queda sin memoria | Usa un plan con más RAM |

Hay más respuestas en las [preguntas frecuentes](../README.md#faq-de-errores-comunes).

**¿Prefieres que lo instale una IA?** Pásale [`INSTALL-IA.md`](../INSTALL-IA.md) a tu asistente.
