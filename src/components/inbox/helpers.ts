/** Utilidades de presentación de la bandeja. */

export function formatTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) {
    return d.toLocaleTimeString("es-MX", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

export function formatRemaining(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

const MEDIA_LABELS: Record<string, string> = {
  image: "Imagen",
  audio: "Audio",
  video: "Video",
  document: "Documento",
  sticker: "Sticker",
  location: "Ubicación",
  contacts: "Contacto compartido",
  template: "Plantilla",
};

export function mediaLabel(type: string): string {
  return MEDIA_LABELS[type] ?? "Contenido";
}

/** 008 — Tamaño humano de un adjunto. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function previewText(preview: string | null): string {
  if (!preview) return "";
  if (MEDIA_LABELS[preview]) return `📎 ${MEDIA_LABELS[preview]}`;
  // Un correo entra con «Asunto: …» como primera línea; en la lista basta el asunto.
  const mail = splitEmailSubject(preview);
  // La lista corta a un renglón con CSS; no hace falta pintar los 10,000 caracteres de un correo largo.
  return (mail ? mail.subject : preview).slice(0, 200);
}

/**
 * Un correo se guarda como «Asunto: <asunto>\n\n<cuerpo>» (ver `server/email/parse.ts`).
 * Aquí se separa para pintar el asunto como encabezado de la burbuja. Si el texto no
 * tiene esa forma devuelve null y se muestra tal cual.
 */
export function splitEmailSubject(text: string | null): { subject: string; body: string } | null {
  if (!text) return null;
  const m = /^Asunto:[ \t]*(.*)(?:\n|$)/.exec(text);
  if (!m) return null;
  const subject = (m[1] ?? "").trim();
  if (!subject) return null;
  return { subject, body: text.slice(m[0].length).replace(/^\n+/, "").trimEnd() };
}
