"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";

/**
 * Campo de contraseña con ojito para mostrarla u ocultarla mientras se escribe.
 * Es un `Input` normal: recibe las mismas props (id, autoComplete, value…), menos
 * `type`, que lo decide el ojito.
 */
export function PasswordInput({
  revealLabel = "contraseña",
  ...props
}: Omit<React.ComponentPropsWithRef<"input">, "type"> & {
  /** Qué se oculta/muestra, para el texto accesible del ojito. */
  revealLabel?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className="pr-10" />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? `Ocultar ${revealLabel}` : `Mostrar ${revealLabel}`}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-text-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft"
      >
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}
