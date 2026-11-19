"use client";

import { useEffect } from "react";
import { buildTranslator } from "@/lib/i18n-dom";
import { startDomTranslation } from "@/lib/i18n-dom-walk";

/**
 * Pone en inglés TODA la interfaz ya pintada (no solo el menú) cuando el idioma es EN: traduce el texto y los
 * atributos visibles con el diccionario y sigue vigilando la página para lo que React pinte después.
 *
 * - El diccionario (`i18n-dict-en`) se carga solo en inglés: en español no pesa nada.
 * - Lo que escribe el negocio (mensajes, prompts, catálogo) no se toca: se excluye lo marcado con `data-no-translate`,
 *   los campos de texto y el código; además solo cambia lo que coincide EXACTO con una frase de la interfaz.
 * - Cambiar de idioma recarga la página, así que no hace falta «deshacer» nada aquí.
 */
export function DomTranslator({ locale }: { locale: "es" | "en" }) {
  useEffect(() => {
    if (locale !== "en") return;
    let disposed = false;
    let stop: (() => void) | null = null;
    void import("@/lib/i18n-dict-en").then(({ DICT_EN }) => {
      if (disposed) return;
      stop = startDomTranslation(document.body, buildTranslator(DICT_EN));
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [locale]);

  return null;
}
