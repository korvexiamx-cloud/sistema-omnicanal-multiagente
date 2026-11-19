"use client";

import { Languages } from "lucide-react";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, nextLocale } from "@/lib/i18n";
import { useLocale, useT } from "@/components/locale-provider";
import { cn } from "@/lib/utils";

/**
 * Cambia el idioma de la interfaz (ES ⇄ EN) y lo recuerda en cookie. Va junto al botón de tema (sol/luna). Muestra
 * el idioma ACTUAL; al pulsar, la página se recarga ya con el idioma nuevo.
 */
export function LanguageToggle({
  className,
  compact = false,
}: {
  className?: string;
  /** Menú compacto: solo el código del idioma («ES»), sin ícono, para que quepa en una columna de 32 px. */
  compact?: boolean;
}) {
  const locale = useLocale();
  const t = useT();
  const label = t("Cambiar idioma");

  function toggle() {
    const next = nextLocale(locale);
    document.cookie = `${LOCALE_COOKIE}=${next};path=/;max-age=${LOCALE_COOKIE_MAX_AGE};samesite=lax`;
    document.documentElement.setAttribute("lang", next);
    // Recarga completa: así toda la interfaz (no solo lo que pinta el servidor) queda en el idioma nuevo.
    window.location.reload();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`${label} (${locale.toUpperCase()})`}
      title={`${t("Idioma")}: ${locale === "es" ? "Español" : "English"}`}
      className={cn(
        "flex items-center gap-1 rounded p-1 text-xs font-semibold uppercase tracking-wide text-text-3 transition-colors hover:text-foreground",
        className
      )}
    >
      {!compact && <Languages className="h-4 w-4" strokeWidth={1.7} />}
      {locale}
    </button>
  );
}
