# Flota de instancias (una instancia por cliente)

Fase 6 de `docs/plan-instancia-por-cliente.md`. Qué hay en el repo y qué sigue pendiente.

## Piezas

| Pieza | Dónde | Estado |
|---|---|---|
| Imagen versionada en ghcr | `.github/workflows/release-image.yml` (tag `vX.Y.Z`) | Escrito, **sin ejecutar** hasta la primera etiqueta |
| Alta de un cliente | `scripts/fleet/provision-cliente.mjs` | Ensayo probado; `--apply` (API de Coolify) **sin probar** contra un Coolify real |
| Estado/monitoreo | `scripts/fleet/fleet-status.mjs` (`/api/health` de cada instancia; sale con 1 si algo falla) | Probado con pruebas unitarias; falta correrlo contra instancias reales |
| Registro de clientes | `fleet/clientes.json` (local, en .gitignore; ejemplo en `fleet/clientes.example.json`) | Listo |
| Lógica pura | `scripts/fleet/lib.mjs` + `tests/unit/flota.test.ts` | Probada |

## Publicar una versión
1. Sube `version` en `package.json` y anótala en `CHANGELOG.md`.
2. `git tag vX.Y.Z && git push --tags`. El workflow valida que la etiqueta coincida con `package.json` y sube `ghcr.io/<org>/<repo>:X.Y.Z`, `:X.Y` y `:latest`.
3. Despliegue **escalonado**: primero la instancia marcada `"canario": true`; si `fleet-status.mjs --esperada X.Y.Z` queda en verde, el resto. Las instancias siempre apuntan a una etiqueta concreta, nunca a `latest` ni a `main`.
4. **Rollback:** cambiar la etiqueta de la app en Coolify a la versión anterior y redesplegar. Las migraciones son hacia adelante: si una versión migró la base, revisa antes si la anterior la tolera.

## Alta de un cliente
```bash
node scripts/fleet/provision-cliente.mjs "Clínica Sol" crm.clinicasol.com dentista --imagen ghcr.io/<org>/<repo> --version 3.1.0
```
Sin `--apply` es un ensayo: escribe `fleet/out/<slug>.env` (secretos propios de esa instancia: guárdalo en tu gestor de contraseñas y bórralo). Con `--apply` y `COOLIFY_URL`, `COOLIFY_TOKEN`, `COOLIFY_PROJECT_UUID`, `COOLIFY_SERVER_UUID` crea la base y la app, carga las variables, pide el despliegue y registra al cliente. La instancia nace con `PLATFORM_MODE=off` (fase 4), `VERTICALS_ENABLED=<giro>` (fase 3) y `ALLOW_SIGNUP=false`. Después: apuntar el DNS y crear al dueño y su organización abriendo la instancia por primera vez.

## Pendiente
- Probar `--apply` contra Coolify con un cliente de pruebas y corregir lo que difiera de la API real.
- Respaldos diarios por instancia: hoy los respaldos a R2 se configuran a mano en Coolify (base y volumen de medios); falta automatizarlos en el alta y **probar una restauración**.
- Correr `fleet-status.mjs` de forma periódica con alertas (cron o el monitoreo de Coolify).
- Ideas del origen (`pnpm doctor`, plantillas `fly.toml`/`railway.toml`/`render.yaml`): no se hicieron.
