"use client";

import { useEffect, useState } from "react";

/**
 * La hora actual en milisegundos, puesta al día cada `intervalMs`. Arranca en 0 y se llena al montar a propósito:
 * leer `Date.now()` en el primer render haría que el HTML del servidor y el del navegador no coincidan. Quien lo use
 * debe tratar 0 como «todavía no sé la hora» (nada está «en curso» todavía).
 */
export function useNowMs(intervalMs = 30_000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
