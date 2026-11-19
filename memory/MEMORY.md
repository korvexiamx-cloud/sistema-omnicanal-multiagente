# Memoria del proyecto

- **Autoguardado (`useAutosave`)**: la línea base se toma UNA vez (`BaselineGate` en `lib/autosave.ts`) y solo se
  vuelve a tomar cuando cambia `resetKey`. Antes, sin `resetKey`, se re-tomaba en cada cambio del valor y NADA se
  guardaba (Modo staff, Comportamiento, avisos…). Si una pantalla «no guarda sola», revisa primero eso.
