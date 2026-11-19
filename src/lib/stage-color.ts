/**
 * Color de cada etapa del pipeline — una sola fuente para Bandeja, Contactos,
 * Pagos y Pipeline, así "Interesado" se ve igual en todo el CRM.
 *
 * Las seis etapas fijas (`lib/pipeline-fixed.ts`) tienen color fijo; un nombre
 * desconocido usa el de su tipo (`won`/`lost`) o, si es abierto, un color
 * estable derivado del nombre (el mismo nombre siempre da el mismo color).
 */
const BY_NAME: Record<string, string> = {
  nuevo: "#8391aa",
  "en conversación": "#0d5bff",
  "en conversacion": "#0d5bff",
  interesado: "#f2a71b",
  cliente: "#1fb35b",
  staff: "#8b5cf6",
  perdido: "#d94a4a",
};

const BY_KIND = { won: "#1fb35b", lost: "#d94a4a" } as const;

const OPEN_PALETTE = ["#0d5bff", "#8b5cf6", "#06b6d4", "#f2a71b", "#ec4899", "#14b8a6"];

export function stageColor(name: string, kind?: string | null): string {
  const byName = BY_NAME[name.trim().toLowerCase()];
  if (byName) return byName;
  if (kind === "won" || kind === "lost") return BY_KIND[kind];
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return OPEN_PALETTE[hash % OPEN_PALETTE.length] ?? "#8391aa";
}
