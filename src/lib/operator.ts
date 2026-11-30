/**
 * El OPERADOR de la instancia: la empresa que vende, administra y da soporte al CRM (hoy el operador). Es distinto
 * de la marca del NEGOCIO (`lib/branding.ts`: nombre, acento y logo que cada negocio pone en su panel).
 *
 * Un solo lugar para lo que antes estaba regado por la app («Pide al operador…», el correo del emisor del estado de
 * cuenta, las URLs de los documentos legales). Cada instancia puede traer su propio operador con variables de
 * entorno, SIN reconstruir la imagen; sin ellas, los valores son los de siempre y nada cambia.
 *
 * Puro: `resolveOperator(env)` no lee `process.env` por su cuenta (se prueba con cualquier env). El servidor usa
 * `getOperator()`; los componentes de cliente leen el operador con `useOperator()` (`components/operator-provider`).
 */

export type Operator = {
  /** Nombre corto con el que se habla del operador en los textos: «Pide a {name} que lo amplíe». */
  name: string;
  /** Forma corta del nombre, para frases como «Pide a {shortName} más agentes». */
  shortName: string;
  /** Nombre del producto: pestaña del navegador, pantalla de entrada, emisor de la verificación en dos pasos. */
  platformName: string;
  /** Rótulo del chat de soporte (en mayúsculas, como lo firma el equipo). */
  supportLabel: string;
  /** Web pública del operador (documentos legales, enlaces). Sin «/» final. */
  siteUrl: string;
  /** Panel de administración de clientes del operador. Sin «/» final. */
  panelUrl: string;
  /** Correo de contacto del operador (estado de cuenta, soporte). */
  email: string;
  /** Teléfono de contacto del operador. */
  phone: string;
};

/** Los valores de siempre: una instancia sin variables de operador se ve y se comporta igual que antes. */
export const OPERATOR_DEFAULTS: Readonly<Operator> = {
  name: "Sistema Omnicanal",
  shortName: "Sistema Omnicanal",
  platformName: "Sistema Omnicanal",
  supportLabel: "SOPORTE",
  siteUrl: "https://example.com",
  panelUrl: "https://admin.example.com",
  email: "contacto@example.com",
  phone: "+00 000 000 0000",
};

type Env = Readonly<Record<string, string | undefined>>;

const clean = (v: string | undefined): string | undefined => {
  const t = v?.trim();
  return t ? t : undefined;
};

/** Solo http(s), sin «/» final: lo demás se ignora y queda el valor por defecto. */
const asUrl = (v: string | undefined): string | undefined => {
  const t = clean(v);
  if (!t) return undefined;
  try {
    const u = new URL(t);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    return t.replace(/\/+$/, "");
  } catch {
    return undefined;
  }
};

/**
 * Lee el operador de las variables `OPERATOR_*`. Derivados: si solo se da `OPERATOR_NAME`, el producto, el rótulo
 * de soporte y la verificación en dos pasos se arman con ese nombre; cada uno se puede fijar aparte.
 */
export function resolveOperator(env: Env): Operator {
  const D = OPERATOR_DEFAULTS;
  const name = clean(env.OPERATOR_NAME)?.slice(0, 40);
  return {
    name: name ?? D.name,
    // Sin forma corta propia, la corta es el nombre completo (un operador nuevo no hereda «el operador»).
    shortName: clean(env.OPERATOR_SHORT_NAME)?.slice(0, 30) ?? name ?? D.shortName,
    platformName: clean(env.OPERATOR_PLATFORM_NAME)?.slice(0, 60) ?? (name ? `${name} CRM` : D.platformName),
    supportLabel: clean(env.OPERATOR_SUPPORT_LABEL)?.slice(0, 60) ?? (name ? `SOPORTE ${name.toUpperCase()}` : D.supportLabel),
    siteUrl: asUrl(env.OPERATOR_SITE_URL) ?? D.siteUrl,
    // `ADMIN_PANEL_URL` ya existía (cobro en línea): sigue valiendo.
    panelUrl: asUrl(env.OPERATOR_PANEL_URL) ?? asUrl(env.ADMIN_PANEL_URL) ?? D.panelUrl,
    email: clean(env.OPERATOR_EMAIL) ?? D.email,
    phone: clean(env.OPERATOR_PHONE) ?? D.phone,
  };
}

/** El operador de esta instancia (solo servidor: lee `process.env` en cada llamada, nunca queda fijo en el build). */
export function getOperator(): Operator {
  return resolveOperator(process.env);
}

/** Lo mínimo que necesita la interfaz (sin correo, teléfono ni folio): es lo que viaja al navegador. */
export type OperatorPublic = Pick<Operator, "name" | "shortName" | "platformName" | "supportLabel" | "siteUrl">;

export function toPublicOperator(o: Operator): OperatorPublic {
  return { name: o.name, shortName: o.shortName, platformName: o.platformName, supportLabel: o.supportLabel, siteUrl: o.siteUrl };
}
