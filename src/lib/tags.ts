/** Etiquetas de contacto — tipos y paleta compartidos por servidor y pantalla. */

export const TAG_COLORS = [
  "blue",
  "green",
  "amber",
  "red",
  "purple",
  "pink",
  "teal",
  "gray",
] as const;

type TagColor = (typeof TAG_COLORS)[number];

/** Color de punto, fondo suave y texto por cada color de la paleta. */
const TAG_COLOR_STYLE: Record<TagColor, { dot: string; bg: string; text: string }> = {
  blue: { dot: "#0d5bff", bg: "rgba(13,91,255,0.10)", text: "#0a49cc" },
  green: { dot: "#16a34a", bg: "rgba(22,163,74,0.12)", text: "#15803d" },
  amber: { dot: "#f2a71b", bg: "rgba(242,167,27,0.16)", text: "#a16207" },
  red: { dot: "#dc2626", bg: "rgba(220,38,38,0.10)", text: "#b91c1c" },
  purple: { dot: "#7c3aed", bg: "rgba(124,58,237,0.10)", text: "#6d28d9" },
  pink: { dot: "#db2777", bg: "rgba(219,39,119,0.10)", text: "#be185d" },
  teal: { dot: "#0d9488", bg: "rgba(13,148,136,0.12)", text: "#0f766e" },
  gray: { dot: "#6b7280", bg: "rgba(107,114,128,0.14)", text: "#4b5563" },
};

export function tagStyle(color: string) {
  return TAG_COLOR_STYLE[
    (TAG_COLORS as readonly string[]).includes(color) ? (color as TagColor) : "gray"
  ];
}

/** Lo mínimo que viaja pegado a un contacto o conversación. */
export type TagLite = { id: string; name: string; color: string };

export type TagDto = TagLite & { contactCount: number; createdAt: string };
