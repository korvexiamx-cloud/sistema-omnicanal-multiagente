import { CATALOG_KIND_META } from "@/lib/catalog-kinds";

/**
 * Historial más corto para el modelo (módulo puro).
 *
 * Cada turno se le manda al modelo la conversación completa, y lo que más pesa NO es lo que dijo el cliente sino lo
 * que el sistema ya mandó: la ficha de 15 líneas de un auto, la lista de 14 horarios, los dos cardes de casas.
 * Eso se reenvía turno tras turno (~6,500 tokens de entrada por llamada en los consumos reales) sin que el modelo lo
 * necesite: el dato ya está en la memoria de la conversación y en el mapa de horarios vigente. Aquí se reemplaza por
 * una línea corta que conserva lo que importa (qué artículo, a qué precio, cuántos horarios), y lo escrito por el
 * cliente o por una persona no se toca.
 */

const KIND_SINGULARS = Object.values(CATALOG_KIND_META).map((k) => k.singular.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
/** Primera línea de una ficha: «📦 Producto: Producto Alfa 100». */
const CARD_HEADER = new RegExp(`^\\S+\\s+(?:${KIND_SINGULARS.join("|")}):\\s*(.+)$`);
const PRICE_LINE = /^(?:💰|🔥)\s*(?:Precio:|¡Oferta!)\s*(.+)$/;
/** Una línea de datos de la ficha: «🏷️ Marca: Marca A», «✅ Disponible». */
const CARD_FIELD = /^\S+\s+[^:\n]{2,40}:\s*.+$|^(?:✅ Disponible|🚫 No disponible)$/;
const SLOT_LINE = /^\s*➡️\s*\d{1,2}:\d{2}\s*$/;
const DAY_LINE = /^\s*📅\s+.+$/;

/** Un mensaje que el SISTEMA mandó, reducido. Texto del cliente o de una persona: llamar solo con salidas del agente. */
export function compactSystemMessage(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!.trim();

    // Ficha del catálogo: el encabezado + sus líneas de datos → «[ficha enviada: nombre — precio]».
    const header = CARD_HEADER.exec(line);
    if (header) {
      let price = "";
      let j = i + 1;
      while (j < lines.length && lines[j]!.trim() && CARD_FIELD.test(lines[j]!.trim())) {
        const p = PRICE_LINE.exec(lines[j]!.trim());
        if (p && !price) price = p[1]!.trim();
        j++;
      }
      // Solo cuenta como ficha si tiene al menos precio o un par de datos (no una frase cualquiera con «Servicio: …»).
      if (j - i >= 3 || price) {
        out.push(`[ficha enviada: ${header[1]!.trim()}${price ? ` — ${price}` : ""}]`);
        i = j;
        continue;
      }
    }

    // Lista de horarios: las líneas «➡️ 10:00» (con sus «📅 día») → «[N horarios ofrecidos]».
    if (SLOT_LINE.test(line) || (DAY_LINE.test(line) && i + 1 < lines.length && SLOT_LINE.test(lines[i + 1] ?? ""))) {
      let n = 0;
      let j = i;
      while (j < lines.length) {
        const l = lines[j]!;
        if (SLOT_LINE.test(l)) {
          n++;
          j++;
        } else if (DAY_LINE.test(l) || !l.trim()) {
          j++;
        } else break;
      }
      out.push(`[${n} horarios ofrecidos]`);
      i = j;
      continue;
    }

    out.push(lines[i]!);
    i++;
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * El historial para el modelo: los mensajes del agente se comprimen, salvo el ÚLTIMO (el modelo tiene que ver tal
 * cual lo que el cliente está contestando). Lo del cliente nunca se toca.
 */
export function compactHistoryForModel<T extends { direction: string; text: string | null }>(
  messages: T[]
): (T & { text: string | null })[] {
  let lastOut = -1;
  messages.forEach((m, idx) => {
    if (m.direction !== "in" && m.text) lastOut = idx;
  });
  return messages.map((m, idx) => {
    if (m.direction === "in" || !m.text || idx === lastOut) return m;
    const compact = compactSystemMessage(m.text);
    return compact && compact !== m.text ? { ...m, text: compact } : m;
  });
}

/** Cuántos mensajes recientes ve el modelo; lo anterior lo cubre la memoria de la conversación. */
export const HISTORY_WINDOW = 16;
