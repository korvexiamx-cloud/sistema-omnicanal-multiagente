"use client";

import { useEffect, useRef, useState } from "react";
import { AutosaveController, BaselineGate, type AutosaveStatus } from "@/lib/autosave";

/**
 * Autoguardado de un ajuste o edición (las CREACIONES siguen con su botón «Crear»).
 *
 * - `value`: lo que hay en pantalla (cualquier cosa serializable a JSON).
 * - `ready`: false mientras se carga del servidor; el primer valor con `ready` en true es la línea base y NO se guarda.
 * - `save`: devuelve true si se guardó, o `{ value }` con lo que quedó en pantalla si el servidor lo normalizó.
 *
 * Para volver a tomar la línea base (p. ej. tras recargar desde el servidor), cambia `resetKey`.
 */
export function useAutosave<T>(opts: {
  value: T;
  ready: boolean;
  save: (value: T) => Promise<boolean | { value: T }>;
  delay?: number;
  /** Cómo comparar valores (por defecto JSON); sirve para ignorar campos pesados o que no se guardan. */
  serialize?: (value: T) => string;
  resetKey?: string | number;
}): { status: AutosaveStatus; retry: () => void } {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const saveRef = useRef(opts.save);
  saveRef.current = opts.save;
  const ctrlRef = useRef<AutosaveController<T> | null>(null);

  if (!ctrlRef.current) {
    ctrlRef.current = new AutosaveController<T>({
      save: (v) => saveRef.current(v),
      delay: opts.delay,
      serialize: opts.serialize,
      onStatus: setStatus,
    });
  }

  // Se guarda lo pendiente al salir de la pantalla.
  useEffect(() => {
    const ctrl = ctrlRef.current;
    return () => ctrl?.dispose();
  }, []);

  // Línea base: la primera vez que hay datos y cada vez que cambia `resetKey` (nunca por un cambio del valor:
  // si la base se moviera con lo escrito, no habría nada que guardar — ver `BaselineGate`).
  const gateRef = useRef<BaselineGate | null>(null);
  if (!gateRef.current) gateRef.current = new BaselineGate();
  useEffect(() => {
    if (!opts.ready) return;
    if (gateRef.current?.take(opts.resetKey)) ctrlRef.current?.baseline(opts.value);
  }, [opts.ready, opts.resetKey, opts.value]);

  useEffect(() => {
    if (!opts.ready || !gateRef.current?.ready) return;
    ctrlRef.current?.update(opts.value);
  }, [opts.ready, opts.value]);

  return { status, retry: () => void ctrlRef.current?.flush() };
}

/** «Guardando… / Guardado ✓ / No se pudo guardar · Reintentar». No ocupa espacio cuando no hay nada que decir. */
export function SaveIndicator({ status, onRetry }: { status: AutosaveStatus; onRetry?: () => void }) {
  if (status === "idle") return null;
  if (status === "error") {
    return (
      <span role="status" className="text-xs text-destructive">
        No se pudo guardar
        {onRetry && (
          <>
            {" · "}
            <button type="button" className="underline" onClick={onRetry}>
              Reintentar
            </button>
          </>
        )}
      </span>
    );
  }
  return (
    <span role="status" className="text-xs text-text-3">
      {status === "saved" ? "Guardado ✓" : "Guardando…"}
    </span>
  );
}
