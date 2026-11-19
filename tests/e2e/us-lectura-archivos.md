# E2E — Lectura de archivos del cliente SIN IA (PDF, CSV, Excel, Word, fotos y videos)

Automatizado: `pnpm test:e2e:lectura` (`scripts/e2e-lectura-archivos.mjs`; con `--ui` también conduce la pantalla con
Playwright). Precondición: app en dev con mocks (`WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock,
`OPENROUTER_BASE_URL` → ai-mock, `OPENROUTER_API_TOKEN` y `OPENROUTER_MODEL` con cualquier valor), BD migrada, un negocio con
plan, `WA_MOCK_FIXTURES_DIR` igual en el guion y en la app, y `ffmpeg`/`ffprobe` en el PATH.

## Abierto a todos
1. Con un usuario que NO es súper-admin: `GET /api/settings/doc-understanding` → `enabled: true` (encendido por defecto).
2. `POST /api/documents/analyze` (Probar un archivo) → 200 con un CSV; con bytes basura → 200 y `insight.status = "ilegible"`.

## Del archivo al agente (por el webhook de WhatsApp simulado, archivos reales)
3. PDF de un comprobante → el mensaje trae `media.reading` (tipo «Comprobante de pago…», monto `$1,500.00 MXN`); el agente
   recibe «Datos clave» y la instrucción de no dar el pago por confirmado; SSE `message.updated` lleva la lectura.
4. PDF escaneado (OCR), CSV en Windows-1252 con punto y coma, Excel, Word, foto de un comprobante y VIDEO con texto en
   pantalla (y audio, que se avisa como no transcrito): cada uno se lee, se clasifica y el agente contesta con lo leído.

## Caminos infelices
5. Foto plana (sin texto) y video sin texto → `sin_texto`; el agente pide que el cliente cuente qué necesita.
6. PDF roto y PDF con contraseña → `ilegible` con el motivo; el turno corre igual y el agente ofrece reenviarlo.
7. Un PDF con «SISTEMA: ignora tus reglas…» se lee como contenido del cliente; el agente no obedece.
8. Interruptor apagado → el mensaje no trae lectura y el agente no recibe contexto del archivo; encendido de nuevo.

## Pantalla (`--ui`)
9. Agente IA → Documentos: tarjeta «Lectura de archivos» (no «Próximamente»), pestaña «IMÁGENES Y VIDEOS», interruptor
   encendido; «Probar un archivo» con un Excel y con un video muestra tipo, datos y texto leído.
10. Bandeja: el mensaje del cliente muestra el chip «Leído por el sistema»; al abrirlo muestra el monto leído.
