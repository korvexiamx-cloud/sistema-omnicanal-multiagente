"use client";

import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  nextThemePreference,
  THEME_COOKIE,
  THEME_COOKIE_MAX_AGE,
  THEME_LABELS,
  type ThemePreference,
} from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useT } from "@/components/locale-provider";

const ICONS = { light: Sun, dark: Moon } as const;

/** Botón que alterna Claro ⇄ Oscuro y persiste la elección en cookie. */
export function ThemeToggle({
  initial,
  className,
  iconShows = "current",
}: {
  initial: ThemePreference;
  className?: string;
  /** "current": el ícono es el tema actual (menú). "next": el del tema al que cambiará (login, como el administrador). */
  iconShows?: "current" | "next";
}) {
  const [pref, setPref] = useState<ThemePreference>(initial);
  const t = useT();

  function cycle() {
    const value = nextThemePreference(pref);
    setPref(value);
    document.documentElement.setAttribute("data-theme", value);
    document.cookie = `${THEME_COOKIE}=${value};path=/;max-age=${THEME_COOKIE_MAX_AGE};samesite=lax`;
  }

  const Icon = ICONS[iconShows === "next" ? nextThemePreference(pref) : pref];
  const label = t(`Tema: ${THEME_LABELS[pref]}`);

  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={label}
      title={`${label} ${t("(clic para cambiar)")}`}
      className={cn(
        "rounded p-1 text-text-3 transition-colors hover:text-foreground",
        className
      )}
    >
      <Icon className="h-4 w-4" strokeWidth={1.7} />
    </button>
  );
}
