"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/**
 * Un dato dentro de una frase (un ID de cuenta o de página) que se ve como
 * puntitos y se muestra al pulsar el ojito. Para las franjas de "Conectado",
 * donde no cabe un campo. Ocultarlo no lo protege del navegador —el valor llega
 * a la página—, pero evita que quede a la vista en capturas o pantallas compartidas.
 */
export function MaskedText({ value, label }: { value: string; label: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      <span className="font-mono">{shown ? value : "••••••••••"}</span>
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? `Ocultar ${label}` : `Mostrar ${label}`}
        aria-pressed={shown}
        className="inline-flex h-5 w-5 items-center justify-center rounded opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
      >
        {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </span>
  );
}
