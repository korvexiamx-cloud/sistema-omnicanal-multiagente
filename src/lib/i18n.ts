/**
 * Idioma de la interfaz (ES/EN), sin dependencias.
 *
 * El texto en ESPAÑOL es la llave: `t("Mensajes")` devuelve «Messages» en inglés y, si una frase aún no tiene
 * traducción, el mismo español. Así la interfaz nunca queda con llaves rotas y se traduce de a poco (menú y login
 * primero; el resto sigue en español hasta que se agregue su línea en `EN`).
 *
 * Lo que escribe el negocio (prompts, catálogo, mensajes a clientes) NO se traduce: es contenido del negocio.
 */
export type Locale = "es" | "en";

export const LOCALE_COOKIE = "kx_lang";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function normalizeLocale(value: string | null | undefined): Locale {
  return value === "en" ? "en" : "es";
}

export function nextLocale(l: Locale): Locale {
  return l === "es" ? "en" : "es";
}

/** Traducciones al inglés, por texto en español. Agregar una línea = traducir esa frase en toda la app. */
export const EN: Readonly<Record<string, string>> = {
  // Menú lateral
  Administración: "Administration",
  Dashboard: "Dashboard",
  Mensajes: "Messages",
  Conversaciones: "Conversations",
  Clientes: "Clients",
  Seguimiento: "Follow-up",
  Contabilidad: "Accounting",
  Recibos: "Receipts",
  "Agente de IA": "AI agent",
  Asistente: "Assistant",
  Canales: "Channels",
  Conexiones: "Connections",
  "App de Meta": "Meta app",
  Negocio: "Business",
  Ajustes: "Settings",
  Equipo: "Team",
  Usuarios: "Users",
  Cuenta: "Account",
  "Mi perfil": "My profile",
  "Mi plan": "My plan",
  Soporte: "Support",
  // Menú: sesión y tema
  "Cerrar sesión": "Sign out",
  "¿Cerrar sesión?": "Sign out?",
  "Sí, salir": "Yes, sign out",
  Cancelar: "Cancel",
  Claro: "Light",
  Oscuro: "Dark",
  "Tema: Claro": "Theme: Light",
  "Tema: Oscuro": "Theme: Dark",
  "(clic para cambiar)": "(click to change)",
  "Activa un plan para desbloquear": "Activate a plan to unlock",
  Pronto: "Soon",
  "En línea": "Online",
  Propietario: "Owner",
  Administrador: "Administrator",
  Agente: "Agent",
  // Inicio de sesión
  "Iniciar sesión": "Sign in",
  "Entra con tu cuenta del equipo": "Sign in with your team account",
  Correo: "Email",
  Contraseña: "Password",
  Entrar: "Sign in",
  "Entrando…": "Signing in…",
  "Correo o contraseña incorrectos.": "Incorrect email or password.",
  "Demasiados intentos. Espera unos minutos.": "Too many attempts. Please wait a few minutes.",
  // Idioma
  Idioma: "Language",
  "Cambiar idioma": "Change language",
};

/** Traduce un texto en español al idioma pedido; sin traducción devuelve el español. Puro (se usa en servidor y cliente). */
export function translate(locale: Locale, text: string, vars?: Record<string, string | number>): string {
  const base = locale === "en" ? (EN[text] ?? text) : text;
  if (!vars) return base;
  return base.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
