# Lectura de archivos del cliente (sin IA)

Cuando un cliente manda un archivo, el CRM lo lee **con código, sin modelo de IA**, y le pasa al agente un resumen corto y
fiable. Está abierto a todos los negocios y encendido por defecto (Agente IA → Documentos / Imágenes y videos tienen el
mismo interruptor `organization.doc_understanding_enabled`).

| Formato | Cómo se lee | Topes |
|---|---|---|
| PDF | texto con pdf-parse; si es escaneado, OCR de las primeras 3 páginas | 25 MB, 30 páginas; con contraseña o dañado → «no se pudo leer» |
| CSV / TXT / TSV | UTF-8, UTF-16 o Windows-1252; delimitador detectado | 4 MB de texto |
| Excel (.xlsx) | ZIP + XML propios: hojas, números, fechas, textos | 25 MB; 5,000 filas por hoja; hojas ocultas fuera |
| Word (.docx) | ZIP + XML propios: párrafos y tablas | 25 MB; 250,000 caracteres |
| Fotos JPG/PNG/WebP | sharp (EXIF, grises, contraste, tamaño) + OCR Tesseract local (español) | 25 MB; 120 Mpx |
| Videos MP4/MOV/WebM/3GP | ffprobe + hasta 8 fotogramas con ffmpeg + OCR; sin texto → «video de X s sin texto legible» | 60 MB; 3 min analizados |

El tipo sale de los **bytes**, nunca de la extensión ni del mime que declare el cliente. El sistema **no describe** fotos o
videos sin texto ni transcribe su audio.

**Garantías**: nunca bloquea el mensaje ni el turno (plazo de 40 s por archivo, 90 s por video; pasado el plazo el turno
corre y el agente pide el dato con naturalidad), concurrencia 1 con descarte ordenado (`server/documents/queue.ts`),
`execFile` sin shell, directorio temporal propio siempre borrado, ZIP con topes medidos al descomprimir, todo marcado como
**contenido del cliente** (nunca instrucciones) y neutralizado antes de llegar al modelo.

**Dónde se ve**: el agente recibe un bloque «[Archivo del cliente …]» con tipo, datos clave y cómo usarlo; la Bandeja
muestra el chip «Leído por el sistema» junto al archivo. Guía de código: fila «LECTURA de lo que manda el cliente» de
`CLAUDE.md`. Prueba de punta a punta: `pnpm test:e2e:lectura` (guion en `tests/e2e/us-lectura-archivos.md`).

**Requisitos del servidor**: `ffmpeg` y `ffprobe` (ya están en la imagen Docker para las notas de voz) y el paquete
`@tesseract.js-data/spa` (incluido en el build standalone). Sin ffmpeg, los videos salen como «no se pudo leer».
