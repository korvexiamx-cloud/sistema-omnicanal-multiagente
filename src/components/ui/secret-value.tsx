"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Valor sensible de solo lectura (URL de webhook con su token, verify token):
 * se ve como puntos y solo se muestra al pulsar el ojito. Ocultarlo no lo
 * protege del navegador —el valor llega a la página—, pero evita que quede a la
 * vista en capturas, pantallas compartidas o por encima del hombro. Devuelve un
 * fragmento (campo + botón) para vivir dentro de la fila `flex` de quien lo usa;
 * el botón de copiar de esa fila sigue copiando el valor real sin revelarlo.
 */
export function SecretValue({
  value,
  label,
  className,
}: {
  value: string;
  /** Qué se está mostrando/ocultando, para el texto accesible del botón. */
  label: string;
  className?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <Input
        readOnly
        autoComplete="off"
        type={shown ? "text" : "password"}
        value={value}
        className={cn("min-w-0 flex-1 font-mono text-xs", className)}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={shown ? `Ocultar ${label}` : `Mostrar ${label}`}
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
      >
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </Button>
    </>
  );
}
