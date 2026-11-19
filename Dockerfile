# ============================================================
# el operador CRM — imagen multi-etapa (Next.js standalone + Node 22)
# Los secretos NO se necesitan en build: llegan en runtime.
# ============================================================

# pnpm se fija y se descarga UNA vez, en una capa que Docker cachea (antes
# `corepack enable` solo creaba el atajo y pnpm se bajaba en cada build, dos
# veces). Mantener la versión igual a "packageManager" de package.json.
FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@11.5.0 --activate

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Commit del que sale la imagen, para que la app pueda decir qué está corriendo.
# Coolify lo inyecta solo; con docker compose se pasa con
# `--build-arg SOURCE_COMMIT=$(git rev-parse HEAD)`. Si falta, la app enseña
# solo la versión de package.json — nunca es un error de build.
ARG SOURCE_COMMIT=""
ENV SOURCE_COMMIT=$SOURCE_COMMIT
RUN pnpm build
# migrate.mjs autocontenido (drizzle-orm + postgres bundleados)
RUN pnpm exec esbuild scripts/migrate.mjs --bundle --platform=node \
    --format=esm --outfile=migrate.bundle.mjs \
    --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"
RUN pnpm exec esbuild scripts/seed/demo.ts --bundle --platform=node \
    --format=esm --outfile=seed-demo.bundle.mjs --alias:@=./src \
    --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"

# Normalizar el pipeline de los negocios existentes a las 6 etapas fijas (vista previa por defecto; ver el script).
RUN pnpm exec esbuild scripts/normalize-pipeline-fijo.mjs --bundle --platform=node \
    --format=esm --outfile=normalize-pipeline.bundle.mjs \
    --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"

# Limpiar las notas [IA] ya guardadas que repiten el nombre/Ficha (vista previa por defecto; ver el script).
RUN pnpm exec esbuild scripts/limpiar-notas-ia.ts --bundle --platform=node \
    --format=esm --outfile=limpiar-notas-ia.bundle.mjs --alias:@=./src \
    --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# ffmpeg: comprime CUALQUIER video que suban al catálogo/conocimiento (el que
# sea que grabe un celular) al formato que acepta WhatsApp — quien sube el
# archivo nunca necesita saber qué es un códec ni instalar nada.
RUN apk add --no-cache ffmpeg
RUN addgroup -S crm && adduser -S crm -G crm
# 008: punto de montaje del volumen de adjuntos, propiedad del usuario de la
# app — el volumen nombrado hereda este dueño al montarse vacío (sin esto,
# monta como root y el guardado de adjuntos falla con EACCES).
RUN mkdir -p /data/media && chown -R crm:crm /data

COPY --from=builder --chown=crm:crm /app/.next/standalone ./
COPY --from=builder --chown=crm:crm /app/.next/static ./.next/static
COPY --from=builder --chown=crm:crm /app/public ./public
COPY --from=builder --chown=crm:crm /app/migrate.bundle.mjs ./migrate.mjs
COPY --from=builder --chown=crm:crm /app/seed-demo.bundle.mjs ./seed-demo.mjs
COPY --from=builder --chown=crm:crm /app/drizzle ./drizzle
COPY --from=builder --chown=crm:crm /app/normalize-pipeline.bundle.mjs ./normalize-pipeline.mjs
COPY --from=builder --chown=crm:crm /app/limpiar-notas-ia.bundle.mjs ./limpiar-notas-ia.mjs

USER crm
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# start-period amplio: cubre las migraciones del arranque
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

# Migrar al BOOT del contenedor nuevo y arrancar el server standalone
CMD ["sh", "-c", "node migrate.mjs && node server.js"]
