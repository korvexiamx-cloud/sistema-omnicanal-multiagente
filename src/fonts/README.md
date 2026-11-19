# Fuentes alojadas

woff2, solo subconjunto latino (el español cabe completo), descargadas de Google Fonts y servidas por `next/font/local` en `src/app/layout.tsx`. El build ya no depende de Google.

| Archivo | Familia | Pesos | Licencia |
|---|---|---|---|
| archivo-normal-100-900 | Archivo (variable) | 100–900 | SIL OFL 1.1 |
| instrument-serif-{normal,italic}-400 | Instrument Serif | 400 | SIL OFL 1.1 |
| plex-mono-normal-{400,500,600} | IBM Plex Mono | 400/500/600 | SIL OFL 1.1 |
| syne-normal-700-800 | Syne (variable) | 700–800 | SIL OFL 1.1 |

La OFL permite uso, alojamiento propio y redistribución con la fuente. Para agregar o cambiar una: baja el `woff2` del bloque `/* latin */` de `https://fonts.googleapis.com/css2?family=…` y regístralo en `layout.tsx`.
