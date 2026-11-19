/**
 * Diseño de la tarjeta de cliente frecuente según el giro del negocio (`lib/business-types.ts`).
 * Parte PURA, sin base de datos: cada giro trae su símbolo de sello, su paleta, el texto de la regla y los premios
 * de arranque. Un giro sin tema (o sin giro elegido) usa el diseño genérico de fábrica.
 */
import { DEFAULT_DESIGN, normalizeDesign, type LoyaltyDesign } from "@/lib/loyalty";

type Palette = { bg: string; fg: string; accent: string };

/** Paletas con buen contraste: texto claro sobre fondo oscuro y acento vivo para sellos y premios. */
const PALETTES = {
  teal: { bg: "#0b3b45", fg: "#ffffff", accent: "#5fd6c8" },
  green: { bg: "#17382a", fg: "#ffffff", accent: "#8bd96a" },
  blue: { bg: "#10264a", fg: "#ffffff", accent: "#6fb1ff" },
  navy: { bg: "#14213d", fg: "#ffffff", accent: "#fca311" },
  purple: { bg: "#2b1750", fg: "#ffffff", accent: "#c4a1ff" },
  rose: { bg: "#40142b", fg: "#ffffff", accent: "#ff9ec4" },
  orange: { bg: "#3a1c0b", fg: "#ffffff", accent: "#ffa94d" },
  red: { bg: "#3d0f14", fg: "#ffffff", accent: "#ff7b7b" },
  gold: { bg: "#2a2410", fg: "#ffffff", accent: "#f2c94c" },
  slate: { bg: "#1f2933", fg: "#ffffff", accent: "#9fb3c8" },
} satisfies Record<string, Palette>;

/** Lo que gana un sello: «Un sello por cada {unidad}». */
type Unit = "visita" | "compra" | "servicio" | "pedido" | "noche" | "clase" | "viaje" | "consulta";

type Theme = {
  /** Nombre corto para el botón («Diseño de dentista»). */
  name: string;
  icon: string;
  /** Otros símbolos que combinan con el giro, para elegir con un toque. */
  icons: string[];
  palette: keyof typeof PALETTES;
  unit: Unit;
  subtitle: string;
  /** Premios en la casilla 4 y en la última (la última siempre lleva premio). */
  reward4: string;
  rewardLast: string;
};

const T = (t: Theme): Theme => t;

/** Tema por id de giro. Los giros que no están aquí caen en el genérico. */
const THEMES: Record<string, Theme> = {
  // Salud
  salud: T({ name: "salud", icon: "🩺", icons: ["🩺", "❤️", "➕", "⭐"], palette: "teal", unit: "consulta", subtitle: "Gracias por cuidar tu salud", reward4: "10% en tu siguiente consulta", rewardLast: "Consulta de cortesía" }),
  dentista: T({ name: "dentista", icon: "🦷", icons: ["🦷", "😁", "✨", "⭐"], palette: "teal", unit: "visita", subtitle: "Gracias por cuidar tu sonrisa", reward4: "10% en tu limpieza", rewardLast: "Limpieza dental gratis" }),
  nutricion: T({ name: "nutrición", icon: "🥗", icons: ["🥗", "🍎", "💪", "⭐"], palette: "green", unit: "consulta", subtitle: "Gracias por cuidar tu alimentación", reward4: "10% en tu plan", rewardLast: "Consulta de seguimiento gratis" }),
  psicologia: T({ name: "psicología", icon: "🌿", icons: ["🌿", "🧠", "💙", "⭐"], palette: "blue", unit: "consulta", subtitle: "Gracias por darte este tiempo", reward4: "10% en tu sesión", rewardLast: "Sesión de cortesía" }),
  asistente_medico: T({ name: "consultorio", icon: "🩺", icons: ["🩺", "❤️", "➕", "⭐"], palette: "teal", unit: "consulta", subtitle: "Gracias por tu confianza", reward4: "10% en tu consulta", rewardLast: "Consulta de cortesía" }),
  optica: T({ name: "óptica", icon: "👓", icons: ["👓", "👁️", "✨", "⭐"], palette: "blue", unit: "compra", subtitle: "Gracias por cuidar tu vista", reward4: "10% en tus micas", rewardLast: "Revisión de la vista gratis" }),
  farmacia: T({ name: "farmacia", icon: "💊", icons: ["💊", "➕", "❤️", "⭐"], palette: "green", unit: "compra", subtitle: "Gracias por tu preferencia", reward4: "5% en tu siguiente compra", rewardLast: "Producto de cortesía" }),
  veterinaria: T({ name: "veterinaria", icon: "🐾", icons: ["🐾", "🐶", "🐱", "⭐"], palette: "orange", unit: "visita", subtitle: "Gracias por cuidar a tu mascota", reward4: "10% en tu consulta", rewardLast: "Baño gratis para tu mascota" }),
  mascotas: T({ name: "mascotas", icon: "🐾", icons: ["🐾", "🐶", "🐱", "🦴"], palette: "orange", unit: "compra", subtitle: "Gracias por consentir a tu mascota", reward4: "10% en tu siguiente compra", rewardLast: "Premio para tu mascota" }),
  // Belleza y bienestar
  belleza: T({ name: "belleza", icon: "✨", icons: ["✨", "💅", "💇", "⭐"], palette: "rose", unit: "servicio", subtitle: "Gracias por consentirte con nosotros", reward4: "10% en tu servicio", rewardLast: "Servicio de cortesía" }),
  barberia: T({ name: "barbería", icon: "✂️", icons: ["✂️", "💈", "🧔", "⭐"], palette: "slate", unit: "visita", subtitle: "Gracias por tu preferencia", reward4: "10% en tu corte", rewardLast: "Corte gratis" }),
  // Deporte
  fitness: T({ name: "gimnasio", icon: "💪", icons: ["💪", "🏋️", "🔥", "⭐"], palette: "red", unit: "clase", subtitle: "Gracias por entrenar con nosotros", reward4: "Una clase de invitado", rewardLast: "Una semana gratis" }),
  club_deportivo: T({ name: "club deportivo", icon: "🏅", icons: ["🏅", "⚽", "🏆", "⭐"], palette: "blue", unit: "clase", subtitle: "Gracias por ser parte del equipo", reward4: "10% en tu mensualidad", rewardLast: "Una clase gratis" }),
  // Comida
  restaurante: T({ name: "restaurante", icon: "🍴", icons: ["🍴", "🍽️", "☕", "⭐"], palette: "orange", unit: "visita", subtitle: "Gracias por sentarte a nuestra mesa", reward4: "Una bebida de cortesía", rewardLast: "Un platillo gratis" }),
  panaderia: T({ name: "panadería", icon: "🥐", icons: ["🥐", "🍞", "🎂", "⭐"], palette: "gold", unit: "compra", subtitle: "Gracias por tu preferencia", reward4: "Un pan de cortesía", rewardLast: "Pastel chico gratis" }),
  floreria: T({ name: "florería", icon: "🌸", icons: ["🌸", "🌹", "💐", "⭐"], palette: "rose", unit: "compra", subtitle: "Gracias por regalar flores", reward4: "10% en tu ramo", rewardLast: "Ramo chico gratis" }),
  // Inmuebles, construcción y autos
  inmobiliaria: T({ name: "inmobiliaria", icon: "🏠", icons: ["🏠", "🔑", "📍", "⭐"], palette: "navy", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Asesoría de cortesía", rewardLast: "Descuento en tu siguiente servicio" }),
  construccion: T({ name: "construcción", icon: "🏗️", icons: ["🏗️", "🔨", "🧱", "⭐"], palette: "gold", unit: "servicio", subtitle: "Gracias por construir con nosotros", reward4: "Visita técnica gratis", rewardLast: "10% en tu siguiente obra" }),
  ferreteria: T({ name: "ferretería", icon: "🔧", icons: ["🔧", "🔨", "🪛", "⭐"], palette: "gold", unit: "compra", subtitle: "Gracias por tu preferencia", reward4: "5% en tu compra", rewardLast: "Herramienta de cortesía" }),
  automotriz: T({ name: "automotriz", icon: "🚗", icons: ["🚗", "🔧", "🛞", "⭐"], palette: "slate", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Revisión gratis", rewardLast: "Servicio de cortesía" }),
  taller_mecanico: T({ name: "taller", icon: "🔧", icons: ["🔧", "🚗", "🛞", "⭐"], palette: "slate", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Revisión gratis", rewardLast: "Cambio de aceite de cortesía" }),
  // Educación y profesionales
  educacion: T({ name: "educación", icon: "🎓", icons: ["🎓", "📚", "✏️", "⭐"], palette: "purple", unit: "clase", subtitle: "Gracias por seguir aprendiendo", reward4: "Una clase de repaso gratis", rewardLast: "Un curso corto de cortesía" }),
  profesional: T({ name: "servicios profesionales", icon: "💼", icons: ["💼", "📄", "✔️", "⭐"], palette: "navy", unit: "servicio", subtitle: "Gracias por tu confianza", reward4: "Asesoría de cortesía", rewardLast: "Descuento en tu siguiente servicio" }),
  juridico: T({ name: "jurídico", icon: "⚖️", icons: ["⚖️", "📄", "✔️", "⭐"], palette: "navy", unit: "servicio", subtitle: "Gracias por tu confianza", reward4: "Consulta de 30 min gratis", rewardLast: "Revisión de documento gratis" }),
  contabilidad: T({ name: "contabilidad", icon: "📊", icons: ["📊", "🧾", "✔️", "⭐"], palette: "blue", unit: "servicio", subtitle: "Gracias por tu confianza", reward4: "Asesoría fiscal de cortesía", rewardLast: "Un mes de servicio gratis" }),
  seguros: T({ name: "seguros", icon: "🛡️", icons: ["🛡️", "✔️", "❤️", "⭐"], palette: "blue", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Revisión de tu póliza gratis", rewardLast: "Descuento en tu renovación" }),
  creditos: T({ name: "créditos", icon: "💳", icons: ["💳", "💰", "✔️", "⭐"], palette: "green", unit: "servicio", subtitle: "Gracias por tu confianza", reward4: "Asesoría financiera de cortesía", rewardLast: "Beneficio en tu siguiente trámite" }),
  servicios_financieros: T({ name: "servicios financieros", icon: "💰", icons: ["💰", "💳", "📈", "⭐"], palette: "green", unit: "servicio", subtitle: "Gracias por tu confianza", reward4: "Asesoría de cortesía", rewardLast: "Beneficio en tu siguiente trámite" }),
  credito_hipotecario: T({ name: "crédito hipotecario", icon: "🏡", icons: ["🏡", "🔑", "💰", "⭐"], palette: "navy", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Asesoría de cortesía", rewardLast: "Descuento en gastos de trámite" }),
  // Marketing y creativos
  marketing: T({ name: "marketing", icon: "📣", icons: ["📣", "🚀", "📈", "⭐"], palette: "purple", unit: "servicio", subtitle: "Gracias por crecer con nosotros", reward4: "Diagnóstico gratis", rewardLast: "Un mes de contenido de cortesía" }),
  contenido: T({ name: "contenido", icon: "🎬", icons: ["🎬", "📱", "✨", "⭐"], palette: "purple", unit: "servicio", subtitle: "Gracias por crear con nosotros", reward4: "Una pieza extra gratis", rewardLast: "Un video corto de cortesía" }),
  foto_video: T({ name: "foto y video", icon: "📸", icons: ["📸", "🎥", "✨", "⭐"], palette: "purple", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Fotos extra de cortesía", rewardLast: "Sesión de fotos gratis" }),
  imprenta: T({ name: "imprenta", icon: "🖨️", icons: ["🖨️", "📄", "🎨", "⭐"], palette: "slate", unit: "pedido", subtitle: "Gracias por tu preferencia", reward4: "10% en tu siguiente pedido", rewardLast: "Pedido chico gratis" }),
  // Comercio y servicios
  comercio: T({ name: "comercio", icon: "🛍️", icons: ["🛍️", "🎁", "❤️", "⭐"], palette: "rose", unit: "compra", subtitle: "Gracias por tu preferencia", reward4: "10% en tu siguiente compra", rewardLast: "Regalo de la casa" }),
  mudanzas: T({ name: "mudanzas", icon: "📦", icons: ["📦", "🚚", "🏠", "⭐"], palette: "orange", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Material de empaque gratis", rewardLast: "Descuento en tu siguiente mudanza" }),
  tintoreria: T({ name: "tintorería", icon: "👔", icons: ["👔", "👕", "✨", "⭐"], palette: "blue", unit: "servicio", subtitle: "Gracias por tu preferencia", reward4: "10% en tu servicio", rewardLast: "Una prenda gratis" }),
  servicios_domicilio: T({ name: "servicios a domicilio", icon: "🛠️", icons: ["🛠️", "🏠", "✔️", "⭐"], palette: "gold", unit: "servicio", subtitle: "Gracias por confiar en nosotros", reward4: "Visita de revisión gratis", rewardLast: "Servicio de cortesía" }),
  // Turismo y eventos
  turismo: T({ name: "turismo", icon: "✈️", icons: ["✈️", "🌎", "🏖️", "⭐"], palette: "blue", unit: "viaje", subtitle: "Gracias por viajar con nosotros", reward4: "10% en tu siguiente viaje", rewardLast: "Un tour de cortesía" }),
  hotel: T({ name: "hotel", icon: "🛎️", icons: ["🛎️", "🛏️", "🌴", "⭐"], palette: "gold", unit: "noche", subtitle: "Gracias por hospedarte con nosotros", reward4: "Desayuno de cortesía", rewardLast: "Una noche gratis" }),
  salon_eventos: T({ name: "salón de eventos", icon: "🎉", icons: ["🎉", "🎂", "🥂", "⭐"], palette: "purple", unit: "servicio", subtitle: "Gracias por celebrar con nosotros", reward4: "Decoración extra de cortesía", rewardLast: "Descuento en tu siguiente evento" }),
};

const UNIT_RULE: Record<Unit, string> = {
  visita: "Un sello por cada visita",
  compra: "Un sello por cada compra",
  servicio: "Un sello por cada servicio",
  pedido: "Un sello por cada pedido",
  noche: "Un sello por cada noche",
  clase: "Un sello por cada clase",
  viaje: "Un sello por cada viaje",
  consulta: "Un sello por cada consulta",
};

export type LoyaltyTheme = {
  /** `null` = genérico (el negocio no eligió giro o su giro aún no tiene diseño propio). */
  businessType: string | null;
  /** Para el botón: «dentista», «turismo»… o «genérico». */
  name: string;
  design: LoyaltyDesign;
  /** Símbolos sugeridos para el sello. */
  icons: string[];
};

const GENERIC_ICONS = ["★", "❤️", "✔️", "⭐"];

/** El diseño de arranque para un giro; sin giro o sin tema propio, el genérico de fábrica. */
export function loyaltyThemeFor(businessTypeId: string | null | undefined): LoyaltyTheme {
  const t = businessTypeId ? THEMES[businessTypeId] : undefined;
  if (!t || !businessTypeId) {
    return { businessType: null, name: "genérico", design: DEFAULT_DESIGN, icons: GENERIC_ICONS };
  }
  const design = normalizeDesign({
    ...DEFAULT_DESIGN,
    ...PALETTES[t.palette],
    subtitle: t.subtitle,
    rule: UNIT_RULE[t.unit],
    stampIcon: t.icon,
    rewards: [
      { slot: 4, label: t.reward4 },
      { slot: DEFAULT_DESIGN.slots, label: t.rewardLast },
    ],
  });
  return { businessType: businessTypeId, name: t.name, design, icons: t.icons };
}

export const LOYALTY_THEME_IDS = Object.keys(THEMES);
