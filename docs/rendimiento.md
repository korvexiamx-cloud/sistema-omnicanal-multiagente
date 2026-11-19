# Rendimiento: medición y hallazgos

Cómo se midió y qué se encontró en la auditoría «la app tarda al cambiar de sección». Las cifras son de la app
de producción construida y corriendo en local con una base real (≈60 tratos, 12 secciones) y **red/CPU
simuladas** (latencia 120 ms, CPU ×4 ≈ un teléfono medio): el servidor local responde en ~15 ms, así que lo que
se ve es la **forma** del problema (cascadas de ida y vuelta) y no la latencia real de Coolify/Cloudflare.

## Herramientas (repetibles)
- `scripts/perf-nav.mjs [--lat ms] [--cpu n] [rutas…]` — clic en el menú → URL / estructura / listo, peticiones
  más lentas por ruta, tareas largas en reposo y conexiones SSE.
- `scripts/perf-idle.mjs [ruta]` — perfil de CPU de la página quieta.
- `scripts/perf-route-profile.mjs [ruta] [cpu]` — dónde se va el hilo principal durante una navegación.
- Conteo de consultas por petición: `alter system set log_min_duration_statement=0` en un Postgres local y contar
  líneas `duration:` por petición.

## Tamaño (next build)
JS compartido 103 kB; rutas de 0.6 a 45 kB (la mayor: `/agent` 45.5 kB → 172 kB First Load; luego `/inbox` 160 kB,
`/settings/team` 151 kB, `/atiendelo` 146 kB). **El bundle no es el problema** (la propia medición de producción
ya lo descartaba: 284 kB totales).

## Hallazgos por impacto
1. **Clic → espera de toda la cascada.** Las rutas son dinámicas y NO tenían `loading.tsx` (salvo Tareas), así que
   Next no las precarga: el clic esperaba el RSC completo (1 ida y vuelta + render del servidor), luego el chunk de la
   página (2.ª) y luego las llamadas `/api/...` de la pantalla (3.ª). Con RTT 120 ms: URL 350–640 ms, y la pantalla
   en blanco hasta entonces. Con el RTT real de producción (≈250 ms) cada escalón pesa el doble: ahí está el
   «~1 s casi idéntico». No hay ningún retardo artificial en el código (se buscó: `setTimeout`, transiciones,
   pantallas con tiempo mínimo, `template.tsx`: no existen).
2. **Pipeline:** cada movimiento del arrastre re-renderizaba todo el tablero (filtrar+ordenar por columna en cada
   render, callbacks nuevos que impedían `memo`). El tablero en sí es barato con ~60 tarjetas (≈90 ms de JS a ×4).
3. **Cada pantalla repite trabajo de autenticación:** 5 consultas SQL de sesión/membresía/plan/permisos por petición
   (24 por carga de página, 4 por navegación RSC), y el menú dispara 7 llamadas al montar.
4. **Conexiones en tiempo real:** `useEvents` abre un `EventSource` por componente (menú + pantalla = 2 a la vez).
5. **Llamadas repetidas** entre pantallas (`/api/settings/team` en Bandeja, Tareas, Tickets, Atiéndelo).
6. Trabajo en reposo: ~1.5–3 % de CPU (animaciones de los puntos de alerta); no hay sondeos pesados.

(Los puntos 3–5 se atacan en los PR `perf/permisos-y-contadores` y `perf/tiempo-real-y-llamadas`.)
