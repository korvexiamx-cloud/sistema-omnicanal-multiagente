type NavCounters = Record<string, number>;

let inFlight: Promise<NavCounters | null> | null = null;
let last: { at: number; data: NavCounters } | null = null;

/**
 * Los contadores del menú y los de las pestañas salen del mismo endpoint y se
 * pedían dos veces al cargar. Aquí comparten la petición: una en vuelo se
 * reutiliza, y quien acepta datos de hace `maxAgeMs` no vuelve a pedirla.
 * Con `maxAgeMs = 0` (refresco por un evento en vivo) siempre se pide dato fresco.
 */
export function fetchNavCounters(maxAgeMs = 0): Promise<NavCounters | null> {
  if (last && Date.now() - last.at < maxAgeMs) return Promise.resolve(last.data);
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetch("/api/nav/counters").catch(() => null);
      if (!res?.ok) return null;
      const data = (await res.json()) as NavCounters;
      last = { at: Date.now(), data };
      return data;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Evento de ventana: «los contadores cambiaron, vuelve a pedirlos» (lo escucha el menú). */
export const NAV_REFRESH_EVENT = "nav:refresh-counters";

/**
 * Avisa al menú que relea los contadores YA. Al marcar un chat como leído el servidor también lo publica por SSE, pero
 * si la página acaba de cargar (refresco) la conexión en vivo puede no estar lista y ese aviso se pierde: el «(1)» de la
 * pestaña se quedaba hasta que otra cosa lo refrescara. Este evento local no depende de la conexión.
 */
export function requestNavRefresh(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(NAV_REFRESH_EVENT));
}
