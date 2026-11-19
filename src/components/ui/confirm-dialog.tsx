"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Confirmaciones DENTRO del CRM, en lugar del cuadro gris del navegador
 * (`window.confirm`). Se usa igual de fácil:
 *
 *   if (!(await confirmDialog("¿Borrar este contacto?"))) return;
 *
 * `<ConfirmHost />` va una sola vez en el layout raíz y pinta el diálogo. Si por
 * alguna razón no estuviera montado, cae al `confirm` del navegador para no
 * dejar la acción trabada.
 */
export type ConfirmOptions = {
  title?: string;
  /** Texto del botón principal. Por defecto «Aceptar». */
  confirmLabel?: string;
  cancelLabel?: string;
  /** Pinta el botón principal en rojo (borrar, desconectar…). */
  danger?: boolean;
};

type Pending = { message: string; options: ConfirmOptions; resolve: (ok: boolean) => void };

let listener: ((p: Pending) => void) | null = null;

export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!listener) {
      resolve(typeof window !== "undefined" ? window.confirm(message) : false);
      return;
    }
    listener({ message, options, resolve });
  });
}

export function ConfirmHost() {
  const [queue, setQueue] = useState<Pending[]>([]);
  const current = queue[0];

  useEffect(() => {
    listener = (p) => setQueue((q) => [...q, p]);
    return () => {
      listener = null;
    };
  }, []);

  function answer(ok: boolean) {
    if (!current) return;
    current.resolve(ok);
    setQueue((q) => q.slice(1));
  }

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        current.resolve(false);
        setQueue((q) => q.slice(1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current]);

  if (!current) return null;
  const { message, options } = current;
  const danger = options.danger ?? /borr|elimin|quit|desconect|descart|cancel/i.test(message);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={options.title ?? "Confirmar"}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) answer(false);
      }}
    >
      <div className="w-full max-w-sm rounded-lg border bg-background p-5 shadow-lg">
        {options.title && <h3 className="text-[15px] font-bold">{options.title}</h3>}
        <p className={`whitespace-pre-line text-[13.5px] leading-relaxed ${options.title ? "mt-1.5 text-text-3" : ""}`}>
          {message}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => answer(false)}>
            {options.cancelLabel ?? "Cancelar"}
          </Button>
          <Button autoFocus variant={danger ? "destructive" : "default"} size="sm" onClick={() => answer(true)}>
            {options.confirmLabel ?? "Aceptar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
