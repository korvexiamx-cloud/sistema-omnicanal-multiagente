"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import { translate, type Locale } from "@/lib/i18n";

const LocaleContext = createContext<Locale>("es");

/** Pone el idioma resuelto en el servidor al alcance de todo componente de cliente (`useT`). */
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** `const t = useT(); t("Mensajes")` → «Messages» en inglés, el mismo texto si aún no hay traducción. */
export function useT(): (text: string, vars?: Record<string, string | number>) => string {
  const locale = useLocale();
  return useCallback((text, vars) => translate(locale, text, vars), [locale]);
}
