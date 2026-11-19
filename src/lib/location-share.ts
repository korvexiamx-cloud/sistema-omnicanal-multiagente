/**
 * Texto con el que se manda un lugar dado de alta (Ajustes → Agenda → Lugares) a un cliente. WhatsApp pide coordenadas
 * para una «ubicación» de mapa y los lugares no las guardan, así que sale una ficha corta con el enlace del mapa, que
 * en todos los canales se abre en la app de mapas. Sin enlace guardado se arma uno de Google Maps con la dirección.
 */
type ShareableLocation = {
  name: string;
  address: string | null;
  googleMapsUrl: string | null;
  appleMapsUrl: string | null;
};

export function mapsLinkFor(l: ShareableLocation): string | null {
  const g = l.googleMapsUrl?.trim();
  if (g) return g;
  const addr = l.address?.trim();
  return addr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.name} ${addr}`)}` : null;
}

export function renderLocationText(l: ShareableLocation): string {
  const lines = [`📍 ${l.name}`];
  if (l.address?.trim()) lines.push(l.address.trim());
  const link = mapsLinkFor(l);
  if (link) lines.push(link);
  const apple = l.appleMapsUrl?.trim();
  if (apple) lines.push(`Apple Maps: ${apple}`);
  return lines.join("\n");
}
