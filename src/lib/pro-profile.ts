import { z } from "zod";

/**
 * Perfil profesional de un miembro (022): campos opcionales y NEUTROS al giro.
 * Cada negocio renombra las etiquetas ("Especialidad" → "Área", "Cédula" →
 * "Certificación") y elige cómo se llama el rol ("Especialista", "Instructor/a"…);
 * los textos por defecto no asumen ningún giro. Compartido entre servidor y
 * cliente, y base de la tarjeta que se manda al cliente (`buildCardFields`).
 */

export const PROFILE_FIELDS = [
  "photo",
  "publicName",
  "title",
  "specialty",
  "yearsExperience",
  "credentials",
  "bio",
  "bioLong",
  "languages",
  "services",
  "links",
  "gallery",
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export const DEFAULT_LABELS: Record<ProfileField, string> = {
  photo: "Foto",
  publicName: "Nombre público",
  title: "Cargo",
  specialty: "Área",
  yearsExperience: "Años de experiencia",
  credentials: "Certificaciones",
  bio: "Presentación",
  bioLong: "Presentación completa",
  languages: "Idiomas",
  services: "Servicios",
  links: "Enlaces",
  gallery: "Galería",
};

export const GALLERY_MAX = 5;
export const LINKS_MAX = 6;
const LANGUAGES_MAX = 8;
const SERVICES_MAX = 30;

/**
 * Tarjeta del profesional que se manda al cliente. TODO apagado por defecto:
 * `enabled` es el interruptor general y cada disparador se activa aparte.
 */
const cardSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  onBooking: z.boolean().optional(),
  onQuestion: z.boolean().optional(),
  onHandoff: z.boolean().optional(),
});
export type CardTrigger = "booking" | "question" | "handoff";

export const proProfileConfigSchema = z.object({
  roleName: z.string().trim().min(1).max(40).optional(),
  card: cardSettingsSchema.optional(),
  labels: z.record(z.enum(PROFILE_FIELDS), z.string().trim().min(1).max(40)).optional(),
});
export type ProProfileConfig = z.infer<typeof proProfileConfigSchema>;

export function parseProProfileConfig(raw: unknown): ProProfileConfig {
  const r = proProfileConfigSchema.safeParse(raw ?? {});
  return r.success ? r.data : {};
}

/**
 * ¿Está permitido mandar la tarjeta por este disparador?
 * - Al confirmar una cita NO sale la tarjeta (solo se nombra a la persona cuando
 *   el cliente pregunta por ella): lo que sale es UNA foto de su galería con la
 *   confirmación, por defecto. Se apaga con `enabled: false` o `onBooking: false`.
 * - Cuando preguntan por un especialista y cuando una persona toma el chat
 *   siguen apagados hasta activarlos (interruptor general + el del disparador).
 */
export function cardAllowed(config: ProProfileConfig, trigger: CardTrigger): boolean {
  const c = config.card;
  if (trigger === "booking") return c?.enabled !== false && c?.onBooking !== false;
  if (!c?.enabled) return false;
  return trigger === "question" ? c.onQuestion === true : c.onHandoff === true;
}

export function resolveLabels(config: ProProfileConfig): Record<ProfileField, string> {
  return { ...DEFAULT_LABELS, ...(config.labels ?? {}) } as Record<ProfileField, string>;
}

const profileLinkSchema = z.object({
  label: z.string().trim().min(1).max(40),
  url: z
    .string()
    .trim()
    .max(300)
    .refine((u) => /^https:\/\/\S+$/i.test(u), "El enlace debe empezar con https://"),
});
export type ProfileLink = z.infer<typeof profileLinkSchema>;

/** Campos editables del perfil (todos opcionales; null = vaciar). */
export const profilePatchSchema = z.object({
  publicName: z.string().trim().max(80).nullable().optional(),
  title: z.string().trim().max(80).nullable().optional(),
  specialty: z.string().trim().max(120).nullable().optional(),
  yearsExperience: z.number().int().min(0).max(80).nullable().optional(),
  credentials: z.string().trim().max(300).nullable().optional(),
  bio: z.string().trim().max(1500).nullable().optional(),
  bioLong: z.string().trim().max(3000).nullable().optional(),
  languages: z.array(z.string().trim().min(1).max(30)).max(LANGUAGES_MAX).optional(),
  links: z.array(profileLinkSchema).max(LINKS_MAX).optional(),
  serviceItemIds: z.array(z.string().min(1).max(60)).max(SERVICES_MAX).optional(),
  hiddenFields: z.array(z.enum(PROFILE_FIELDS)).optional(),
  showToClients: z.boolean().optional(),
});
export type ProfilePatch = z.infer<typeof profilePatchSchema>;

export type GalleryImage = { id: string; path: string };

/** Perfil tal como lo ve el editor (galería con URL servida por el CRM). */
export type MemberProfileDto = {
  id: string;
  userId: string;
  name: string;
  photoUrl: string | null;
  publicName: string | null;
  title: string | null;
  specialty: string | null;
  yearsExperience: number | null;
  credentials: string | null;
  bio: string | null;
  bioLong: string | null;
  languages: string[];
  links: ProfileLink[];
  serviceItemIds: string[];
  gallery: { id: string }[];
  hiddenFields: ProfileField[];
  showToClients: boolean;
};

export type ProfileSource = Pick<
  MemberProfileDto,
  | "name"
  | "photoUrl"
  | "publicName"
  | "title"
  | "specialty"
  | "yearsExperience"
  | "credentials"
  | "bio"
  | "bioLong"
  | "languages"
  | "links"
  | "serviceItemIds"
  | "hiddenFields"
  | "showToClients"
> & { gallery: unknown[] };

type CardField = { key: ProfileField; label: string; value: string };

/**
 * Lo que de verdad se puede mostrar a un cliente: solo datos LLENOS y no
 * ocultos, y nada si el interruptor general está apagado. Jamás completa ni
 * inventa nada. Los servicios llegan ya resueltos a nombres (`serviceNames`).
 */
export function buildCardFields(
  p: ProfileSource,
  config: ProProfileConfig,
  serviceNames: string[] = []
): CardField[] {
  if (!p.showToClients) return [];
  const labels = resolveLabels(config);
  const hidden = new Set(p.hiddenFields);
  const out: CardField[] = [];
  const add = (key: ProfileField, value: string | null | undefined) => {
    const v = (value ?? "").trim();
    if (v && !hidden.has(key)) out.push({ key, label: labels[key], value: v });
  };
  add("publicName", p.publicName?.trim() || p.name);
  add("title", p.title);
  add("specialty", p.specialty);
  add("yearsExperience", p.yearsExperience == null ? null : `${p.yearsExperience}`);
  add("credentials", p.credentials);
  add("bio", p.bio);
  add("bioLong", p.bioLong);
  add("languages", p.languages.join(", "));
  add("services", serviceNames.join(", "));
  add("links", p.links.map((l) => `${l.label}: ${l.url}`).join("\n"));
  return out;
}

/**
 * Texto de la tarjeta (sin marcado: ningún canal lo interpreta igual). Primero
 * el nombre, luego «Etiqueta: valor» y, al final, la descripción. Recorta por
 * BYTES al `maxBytes` del canal sin partir una palabra de más.
 */
const byteLength = (s: string) => new TextEncoder().encode(s).length;

export function renderCardText(fields: CardField[], maxBytes: number | null): string {
  const name = fields.find((f) => f.key === "publicName");
  const body = fields.filter((f) => f.key !== "publicName");
  const short = body.filter((f) => f.key !== "bio" && f.key !== "bioLong" && f.key !== "links");
  const longs = body.filter((f) => f.key === "bio" || f.key === "bioLong");
  const links = body.filter((f) => f.key === "links");
  const parts = [
    name?.value,
    short.map((f) => (f.key === "title" ? f.value : `${f.label}: ${f.value}`)).join("\n"),
    ...longs.map((f) => f.value),
    ...links.map((f) => f.value),
  ].filter((p): p is string => Boolean(p && p.trim()));
  let text = parts.join("\n\n");
  if (maxBytes && byteLength(text) > maxBytes) {
    // Se quita lo más largo primero (presentación completa), después la corta, hasta que quepa.
    const drop = ["bioLong", "bio"];
    let kept = fields;
    for (const k of drop) {
      kept = kept.filter((f) => f.key !== k);
      text = renderCardText(kept, null);
      if (byteLength(text) <= maxBytes) return text;
    }
    while (byteLength(text) > maxBytes - 3) text = text.slice(0, -1);
    text = text.trimEnd() + "…";
  }
  return text;
}

/**
 * Vista previa de la tarjeta tal como saldría por un canal. La usa Mi perfil con lo que se está escribiendo (aunque
 * todavía no se haya guardado) y arma lo MISMO que el envío (`buildCardFields` + `renderCardText`). Siempre la arma como
 * si «Mostrar a clientes» estuviera encendido: quien la pinta avisa si está apagado.
 */
export function previewCard(
  p: ProfileSource,
  config: ProProfileConfig,
  serviceNames: string[],
  channel: { maxTextBytes: number | null; outboundMedia: boolean }
): { empty: boolean; text: string; photoUrl: string | null; trimmed: boolean; photoDropped: boolean } {
  const fields = buildCardFields({ ...p, showToClients: true }, config, serviceNames);
  const text = renderCardText(fields, channel.maxTextBytes);
  const hasPhoto =
    !p.hiddenFields.includes("photo") && /^data:image\/(?:jpeg|png|webp);base64,/.test(p.photoUrl ?? "");
  return {
    empty: fields.length === 0,
    text,
    photoUrl: hasPhoto && channel.outboundMedia ? p.photoUrl : null,
    trimmed: text !== renderCardText(fields, null),
    photoDropped: hasPhoto && !channel.outboundMedia,
  };
}
