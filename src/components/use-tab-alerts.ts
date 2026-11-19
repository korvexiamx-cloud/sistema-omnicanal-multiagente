"use client";

import { useEffect, useRef } from "react";

/**
 * Avisos en la pestaña del navegador: prefija el título con «(N)» mientras haya
 * mensajes sin leer y, si la pestaña está en segundo plano, lanza una
 * notificación del sistema al llegar un mensaje entrante.
 */
export function useTabAlerts(unread: number): void {
  const baseTitle = useRef<string | null>(null);

  // Contador en el título. Guardamos el título base para no acumular prefijos.
  useEffect(() => {
    const strip = (t: string) => t.replace(/^\(\d+\+?\)\s*/, "");
    if (baseTitle.current === null) baseTitle.current = strip(document.title);

    const apply = () => {
      const base = strip(document.title);
      baseTitle.current = base;
      const label = unread > 99 ? "99+" : String(unread);
      const next = unread > 0 ? `(${label}) ${base}` : base;
      if (document.title !== next) document.title = next;
    };
    apply();

    // Next cambia el título al navegar: reaplicar el prefijo.
    const observer = new MutationObserver(apply);
    const el = document.querySelector("title");
    if (el) observer.observe(el, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [unread]);

  // Pedir permiso la primera vez que la persona interactúa (los navegadores
  // bloquean la petición si no viene de un gesto).
  useEffect(() => {
    if (typeof Notification === "undefined" || Notification.permission !== "default") return;
    const ask = () => {
      void Notification.requestPermission().catch(() => undefined);
    };
    window.addEventListener("pointerdown", ask, { once: true });
    return () => window.removeEventListener("pointerdown", ask);
  }, []);
}

/** Notificación del sistema para un mensaje entrante, solo con la pestaña oculta. */
export function notifyIncoming(message: unknown): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if (!document.hidden) return;
  const m = message as { direction?: string; text?: string | null; id?: string } | null;
  if (!m || m.direction !== "in") return;
  try {
    const n = new Notification("Nuevo mensaje", {
      body: m.text?.slice(0, 140) || "Recibiste un archivo o mensaje multimedia",
      tag: "inbox-message",
    });
    n.onclick = () => {
      window.focus();
      if (!location.pathname.startsWith("/comunicacion/bandeja")) location.assign("/comunicacion/bandeja");
      n.close();
    };
  } catch {
    // algunos navegadores móviles no permiten new Notification(): ignorar
  }
}
