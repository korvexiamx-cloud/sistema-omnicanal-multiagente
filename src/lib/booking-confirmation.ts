/**
 * Mensaje de confirmación de cita (Negocio → Agenda).
 *
 * El agente no redacta la confirmación: el sistema la arma con los datos REALES
 * de la cita (quién, qué, cuándo, con quién y dónde) usando una plantilla que
 * el negocio puede cambiar. Cada negocio ve lo suyo: una línea cuyos datos no
 * existen (p. ej. «Enlace» en una cita presencial) simplemente no aparece.
 *
 * Módulo puro (sin BD ni red): lo usan el motor del agente, la pantalla de
 * Agenda y las pruebas.
 */

export const CONFIRMATION_MAX_LENGTH = 1500;

export type ConfirmationData = {
  nombre?: string | null;
  servicio?: string | null;
  fecha?: string | null;
  hora?: string | null;
  /** Cuánto dura el servicio, p. ej. «2 h». */
  duracion?: string | null;
  profesional?: string | null;
  lugar?: string | null;
  direccion?: string | null;
  /** El mapa que haya (Google, o Apple si no hay de Google): para plantillas antiguas. */
  mapa?: string | null;
  mapa_google?: string | null;
  mapa_apple?: string | null;
  enlace?: string | null;
  /** Enlace para agregar la cita al calendario del cliente (.ics); se actualiza solo si la cita cambia. */
  calendario?: string | null;
  /** Línea sobre la invitación de Google Calendar (llega al correo / pide el correo); vacía si no aplica. */
  invitacion?: string | null;
};

type ConfirmationVariable = {
  key: keyof ConfirmationData;
  label: string;
  /** Valor de muestra para la vista previa. */
  example: string;
};

const CONFIRMATION_VARIABLES: ConfirmationVariable[] = [
  { key: "nombre", label: "Nombre del cliente", example: "Laura" },
  { key: "servicio", label: "Servicio", example: "Asesoría inicial" },
  { key: "fecha", label: "Fecha", example: "Miércoles 7 de octubre" },
  { key: "hora", label: "Hora", example: "4:00 p.m." },
  { key: "duracion", label: "Duración del servicio", example: "2 h" },
  { key: "profesional", label: "Quién atiende", example: "Elena Martínez" },
  { key: "lugar", label: "Lugar", example: "Sucursal Centro" },
  { key: "direccion", label: "Dirección", example: "Av. Principal #123, local 4" },
  { key: "mapa_google", label: "Mapa de Google", example: "https://maps.google.com/?q=Sucursal+Centro" },
  { key: "mapa_apple", label: "Mapa de Apple", example: "https://maps.apple.com/?q=Sucursal+Centro" },
  { key: "mapa", label: "Mapa (el que haya)", example: "https://maps.google.com/?q=Sucursal+Centro" },
  { key: "enlace", label: "Enlace de la reunión", example: "https://meet.example.com/abc" },
  { key: "calendario", label: "Enlace para agregar al calendario", example: "https://crm.ejemplo.com/api/public/calendar/cita.ics" },
  { key: "invitacion", label: "Invitación de Google Calendar", example: "📧 La invitación de Google Calendar llega a tu correo y se actualiza sola" },
];

export const SAMPLE_CONFIRMATION_DATA: ConfirmationData = Object.fromEntries(
  CONFIRMATION_VARIABLES.map((v) => [v.key, v.example])
) as ConfirmationData;

/**
 * Plantilla por defecto: sirve a cualquier giro (sucursal, taller,
 * asesoría…) porque solo muestra los datos que la cita realmente tiene.
 */
export const DEFAULT_CONFIRMATION_TEMPLATE = [
  "✅ ¡Tu cita está confirmada, {nombre}!",
  "",
  "📋 Servicio: {servicio}",
  "📅 Fecha: {fecha}",
  "🕐 Hora: {hora}",
  "⏱️ Duración: {duracion}",
  "👤 Te atiende: {profesional}",
  "📍 Lugar: {lugar}",
  "🧭 Dirección: {direccion}",
  "🗺️ Google Maps: {mapa_google}",
  "🍎 Apple Maps: {mapa_apple}",
  "🔗 Enlace: {enlace}",
  "📅 Agregar a mi calendario: {calendario}",
  "{invitacion}",
  "",
  "Si necesitas cambiar o cancelar tu cita, avísanos por aquí.",
].join("\n");

/** Qué mensaje de cita es: el negocio puede cambiar cada uno por separado. */
export type BookingMessageKind = "confirmation" | "reschedule" | "cancel";

/** Cuando una cita se mueve: el mismo detalle que la confirmación, con el nuevo horario. */
export const DEFAULT_RESCHEDULE_TEMPLATE = [
  "🔄 ¡Tu cita se movió, {nombre}!",
  "",
  "📋 Servicio: {servicio}",
  "📅 Fecha: {fecha}",
  "🕐 Hora: {hora}",
  "⏱️ Duración: {duracion}",
  "👤 Te atiende: {profesional}",
  "📍 Lugar: {lugar}",
  "🧭 Dirección: {direccion}",
  "🗺️ Google Maps: {mapa_google}",
  "🍎 Apple Maps: {mapa_apple}",
  "🔗 Enlace: {enlace}",
  "📅 Actualizar mi calendario: {calendario}",
  "{invitacion}",
  "",
  "Si necesitas cambiarla otra vez, avísanos por aquí.",
].join("\n");

/** Cuando una cita se cancela: qué cita era y cómo volver a agendar. */
export const DEFAULT_CANCEL_TEMPLATE = [
  "❌ Tu cita fue cancelada, {nombre}.",
  "",
  "📋 Servicio: {servicio}",
  "📅 Fecha: {fecha}",
  "🕐 Hora: {hora}",
  "👤 Con: {profesional}",
  "🗓️ Quitar de mi calendario: {calendario}",
  "",
  "Cuando quieras agendar de nuevo, aquí estoy.",
].join("\n");

const DEFAULT_TEMPLATES: Record<BookingMessageKind, string> = {
  confirmation: DEFAULT_CONFIRMATION_TEMPLATE,
  reschedule: DEFAULT_RESCHEDULE_TEMPLATE,
  cancel: DEFAULT_CANCEL_TEMPLATE,
};

/** Variables que NO hacen desaparecer su línea cuando vienen vacías (van dentro de una frase). */
const INLINE_KEYS = new Set<string>(["nombre"]);

const VARIABLE_RE = /\{\{?\s*([a-zA-Z_]+)\s*\}\}?/g;

/**
 * Llena la plantilla con los datos de la cita.
 * - Acepta `{variable}` y `{{variable}}`.
 * - Una línea con datos (servicio, fecha…) donde TODOS sus datos vienen vacíos se omite.
 * - `{nombre}` es parte de una frase: si falta, la frase se limpia («…confirmada, !» → «…confirmada!»).
 * - Una variable desconocida cuenta como vacía.
 */
export function renderConfirmation(template: string, data: ConfirmationData): string {
  const out: string[] = [];
  for (const raw of template.replace(/\r\n/g, "\n").split("\n")) {
    let hasBlockVar = false;
    let blockHasValue = false;
    let inlineEmpty = false;
    const line = raw.replace(VARIABLE_RE, (_m, name: string) => {
      const key = name.toLowerCase();
      const v = (data as Record<string, string | null | undefined>)[key];
      const value = typeof v === "string" ? v.trim() : "";
      if (INLINE_KEYS.has(key)) {
        if (!value) inlineEmpty = true;
      } else {
        hasBlockVar = true;
        if (value) blockHasValue = true;
      }
      return value;
    });
    if (hasBlockVar && !blockHasValue) continue;
    out.push(
      inlineEmpty
        ? line
            .replace(/\s+([,!?.:;])/g, "$1")
            .replace(/,\s*([!?.])/g, "$1")
            .replace(/ {2,}/g, " ")
            .trimEnd()
        : line.trimEnd()
    );
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Texto final: la plantilla del negocio, o la de por defecto si no hay o quedó vacía. */
export function effectiveTemplate(
  custom: string | null | undefined,
  kind: BookingMessageKind = "confirmation"
): string {
  return custom?.trim() ? custom : DEFAULT_TEMPLATES[kind];
}

/** Limpia lo que llega de la pantalla: recorta, limita el largo y vacío → null (= por defecto). */
export function normalizeConfirmationTemplate(input: string | null | undefined): string | null {
  const t = (input ?? "").replace(/\r\n/g, "\n").trim();
  if (!t) return null;
  return t.slice(0, CONFIRMATION_MAX_LENGTH);
}

// ── Asistente: de casillas a plantilla ────────────────────────────────────

export type ConfirmationWizardInclude = {
  servicio: boolean;
  fecha: boolean;
  hora: boolean;
  profesional: boolean;
  lugar: boolean;
  direccion: boolean;
  mapaGoogle: boolean;
  mapaApple: boolean;
  enlace: boolean;
  /** Enlace para agregar la cita al calendario del cliente. */
  calendario: boolean;
  /** Línea de la invitación de Google Calendar (solo sale si el negocio invita por Google). */
  invitacion: boolean;
};

export type ConfirmationWizardState = {
  /** Llamar al cliente por su nombre en el saludo. */
  usarNombre: boolean;
  emojis: boolean;
  /** Frase de apertura; vacía = «¡Tu cita está confirmada!». Puede usar {variables}. */
  saludo: string;
  incluir: ConfirmationWizardInclude;
  /** Texto final (una indicación, un recordatorio, una despedida…). */
  cierre: string;
};

export const DEFAULT_WIZARD_STATE: ConfirmationWizardState = {
  usarNombre: true,
  emojis: true,
  saludo: "",
  incluir: {
    servicio: true,
    fecha: true,
    hora: true,
    profesional: true,
    lugar: true,
    direccion: true,
    mapaGoogle: true,
    mapaApple: true,
    enlace: true,
    calendario: true,
    invitacion: true,
  },
  cierre: "Si necesitas cambiar o cancelar tu cita, avísanos por aquí.",
};

const WIZARD_LINES: {
  key: keyof ConfirmationWizardInclude;
  /** Variable de la plantilla que llena esta línea. */
  variable: string;
  emoji: string;
  label: string;
}[] = [
  { key: "servicio", variable: "servicio", emoji: "📋", label: "Servicio" },
  { key: "fecha", variable: "fecha", emoji: "📅", label: "Fecha" },
  { key: "hora", variable: "hora", emoji: "🕐", label: "Hora" },
  { key: "profesional", variable: "profesional", emoji: "👤", label: "Te atiende" },
  { key: "lugar", variable: "lugar", emoji: "📍", label: "Lugar" },
  { key: "direccion", variable: "direccion", emoji: "🧭", label: "Dirección" },
  { key: "mapaGoogle", variable: "mapa_google", emoji: "🗺️", label: "Google Maps" },
  { key: "mapaApple", variable: "mapa_apple", emoji: "🍎", label: "Apple Maps" },
  { key: "enlace", variable: "enlace", emoji: "🔗", label: "Enlace" },
  { key: "calendario", variable: "calendario", emoji: "📅", label: "Agregar a mi calendario" },
  // Sin etiqueta: la línea ya trae su propio texto y emoji (y no sale si el negocio no invita por Google Calendar).
  { key: "invitacion", variable: "invitacion", emoji: "", label: "" },
];

/** El texto de la línea del calendario según el mensaje: al confirmar se agrega, al mover se actualiza, al cancelar se quita. */
const CALENDAR_LABEL: Record<BookingMessageKind, string> = {
  confirmation: "Agregar a mi calendario",
  reschedule: "Actualizar mi calendario",
  cancel: "Quitar de mi calendario",
};

/** Estado inicial del asistente de cada mensaje (el cierre cambia según el caso). */
export function defaultWizardState(kind: BookingMessageKind): ConfirmationWizardState {
  const cierre = {
    confirmation: DEFAULT_WIZARD_STATE.cierre,
    reschedule: "Si necesitas cambiarla otra vez, avísanos por aquí.",
    cancel: "Cuando quieras agendar de nuevo, aquí estoy.",
  }[kind];
  const incluir = { ...DEFAULT_WIZARD_STATE.incluir };
  if (kind === "cancel") {
    incluir.lugar = incluir.direccion = incluir.mapaGoogle = incluir.mapaApple = incluir.enlace = incluir.invitacion = false;
  }
  return { ...DEFAULT_WIZARD_STATE, incluir, cierre };
}

const WIZARD_GREETING: Record<BookingMessageKind, { emoji: string; conNombre: string; sinNombre: string }> = {
  confirmation: { emoji: "✅", conNombre: "¡Tu cita está confirmada, {nombre}!", sinNombre: "¡Tu cita está confirmada!" },
  reschedule: { emoji: "🔄", conNombre: "¡Tu cita se movió, {nombre}!", sinNombre: "¡Tu cita se movió!" },
  cancel: { emoji: "❌", conNombre: "Tu cita fue cancelada, {nombre}.", sinNombre: "Tu cita fue cancelada." },
};

/** Arma la plantilla a partir de las respuestas del asistente. */
export function buildConfirmationTemplate(
  state: ConfirmationWizardState,
  kind: BookingMessageKind = "confirmation"
): string {
  const e = (emoji: string) => (state.emojis ? `${emoji} ` : "");
  const g = WIZARD_GREETING[kind];
  const saludo = state.saludo.trim() || (state.usarNombre ? g.conNombre : g.sinNombre);
  const datos = WIZARD_LINES.filter((l) => state.incluir[l.key] && !(l.key === "invitacion" && kind === "cancel")).map((l) => {
    if (l.key === "invitacion") return `{${l.variable}}`;
    return `${e(l.key === "calendario" ? (kind === "cancel" ? "🗓️" : l.emoji) : l.emoji)}${l.key === "calendario" ? CALENDAR_LABEL[kind] : l.label}: {${l.variable}}`;
  });
  const parts = [
    `${e(g.emoji)}${saludo}`,
    datos.length > 0 ? datos.join("\n") : null,
    state.cierre.trim() || null,
  ].filter(Boolean) as string[];
  return normalizeConfirmationTemplate(parts.join("\n\n")) ?? DEFAULT_CONFIRMATION_TEMPLATE;
}
