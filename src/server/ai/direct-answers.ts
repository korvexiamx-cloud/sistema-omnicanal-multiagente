import { shortMapUrl } from "@/lib/map-links";

/**
 * Preguntas de información del negocio que contesta el CÓDIGO con los datos configurados, sin modelo:
 * dónde están, quién los atiende y qué servicios/productos ofrecen. Son datos que el negocio ya capturó
 * (ubicaciones, equipo, catálogo): el modelo solo podía equivocarlos o inventarlos.
 *
 * Muy conservador a propósito: solo se activa con una pregunta corta y clara sobre UN tema. Si el mensaje mezcla
 * otra cosa (agendar, precio, un nombre propio…) o no hay datos que decir, devuelve null y sigue el turno normal.
 *
 * Módulo puro (sin BD ni red): lo usa el pipeline y las pruebas.
 */

type InfoTopic = "ubicacion" | "equipo" | "servicios";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Palabras que indican que el cliente quiere otra cosa a la vez: ahí decide el turno normal. */
const MIXED =
  /\b(agend\w*|cita|reserv\w*|apart\w*|cuanto|precio|costo|cuesta|pagar|pago|tarjeta|factura|cancel\w*|cambiar|mover|reprogram\w*|urgente|dolor|queja|reclamo|horario|abren|cierran)\b/;

/** Una segunda pregunta pegada a la primera («y hay estacionamiento», «y a qué hora abren», «y aceptan…»). */
const EXTRA_QUESTION =
  /\b(hay|tienen|tiene|tienes|cuentan|cuenta|aceptan|acepta|puedo|pueden|se puede|como|cuando|cual|cuales|quien|quienes|cuanto|cuantos|a que hora|hasta que hora|que dias|que horario|estacionamiento|parqueo|requisitos|incluye)\b/;

const UBICACION =
  /\b(donde (estan|estas|se ubican|se encuentran|quedan|queda|es|esta)|en donde (estan|se ubican|quedan)|ubicacion|ubicados|direccion|como llego|como llegar|me pasas la ubicacion|me mandas la ubicacion|mapa)\b/;

/**
 * Un cliente que COMPARTE su propia dirección o ubicación («mi dirección es…», «te comparto mi ubicación», «les mando
 * mi ubicación») NO está preguntando la del negocio: ahí contesta el modelo / el flujo de entrega.
 */
const CLIENT_OWN_LOCATION =
  /\b(mi|mis) (direccion|ubicacion|domicilio|casa)\b|\b(te|les|le) (comparto|mando|envio|paso|dejo|escribo)\b.*\b(ubicacion|direccion)\b|\bdireccion (es|seria)\b|\bestoy (en|aqui)\b/;

/**
 * Pedir una PERSONA o un área («hablar con el equipo de ventas», «pásame con alguien del equipo») es pedir atención,
 * no la lista de profesionales.
 */
const WANTS_A_PERSON =
  /\b(hablar|comunicar\w*|platicar|contactar|pasar\w*|pasame|transfer\w*|conectar\w*|ponme|ponerme|comunicame)\b|\bequipo de (ventas|soporte|atencion|servicio|cobranza|cobranzas|facturacion|cuentas|administracion|marketing|compras|ayuda)\b/;

/** Palabras genéricas de equipo que valen para cualquier giro; las propias de cada giro salen del rol (`teamTermsFromRole`). */
const TEAM_NOUNS_BASE = ["especialistas", "profesionales", "empleados", "colaboradores"];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const pluralOf = (w: string) => (/[aeiou]$/.test(w) ? `${w}s` : `${w}es`);

/**
 * Plurales («asesores», «especialistas», «instructoras») del nombre del rol que cada negocio le puso a su gente
 * (Ajustes → Equipo, p. ej. «Especialista», «Instructor/a», «Asesor/a»). Así «¿qué instructores tienen?» se reconoce sin tocar
 * código para cada giro. Un rol de una sola palabra o con «/a» al final; lo demás se ignora.
 */
export function teamTermsFromRole(roleName: string | null | undefined): string[] {
  const [rawBase = "", rawSuffix = ""] = (roleName ?? "").split("/");
  const base = norm(rawBase);
  if (base.length < 3 || base.includes(" ")) return [];
  const out = new Set([pluralOf(base)]);
  if (norm(rawSuffix) === "a") out.add(pluralOf(`${base.replace(/o$/, "")}a`));
  return [...out].filter((t) => !TEAM_NOUNS_BASE.includes(t));
}

function equipoRegex(extra: string[] = []): RegExp {
  const nouns = [...TEAM_NOUNS_BASE, ...extra.map(escapeRe)].join("|");
  return new RegExp(
    `\\b(quienes (son|atienden|trabajan)|quienes atienden|que (${nouns})|cuantos (${nouns})|(${nouns}) (tienen|hay|trabajan|atienden)|su equipo|nuestro equipo|el equipo)\\b`
  );
}
const EQUIPO = equipoRegex();

const SERVICIOS =
  /\b(que (servicios|tratamientos|productos|cursos|clases|paquetes|planes) (tienen|manejan|ofrecen|hay|ofertan)|que ofrecen|que manejan|que servicios|que tratamientos|cual es (su|el) catalogo|catalogo|lista de servicios|lista de tratamientos|menu de servicios)\b/;

/** Detecta el tema de una pregunta de información; null si no es una de estas o mezcla otras cosas. */
export function detectInfoTopic(text: string | null | undefined, opts: { teamTerms?: string[] } = {}): InfoTopic | null {
  if (!text) return null;
  const t = norm(text);
  if (!t || t.length > 90) return null;
  if (MIXED.test(t)) return null;
  const equipo = opts.teamTerms?.length ? equipoRegex(opts.teamTerms) : EQUIPO;
  const hits: InfoTopic[] = [];
  if (UBICACION.test(t) && !CLIENT_OWN_LOCATION.test(t)) hits.push("ubicacion");
  if (equipo.test(t) && !WANTS_A_PERSON.test(t)) hits.push("equipo");
  if (SERVICIOS.test(t)) hits.push("servicios");
  if (hits.length !== 1) return null;
  // «¿Dónde están y hay estacionamiento?»: la respuesta fija solo trae la ubicación y la segunda pregunta se perdía.
  // Se separa el mensaje en cláusulas; las que hablan del tema detectado se descartan y si en otra queda una pregunta,
  // contesta el modelo (que sí ve la ubicación, el equipo y el conocimiento del negocio).
  const isTopic = (c: string) => UBICACION.test(c) || equipo.test(c) || SERVICIOS.test(c);
  const others = text
    .split(/[?¿;,]|\s+y\s+/i)
    .map((c) => norm(c))
    .filter((c) => c.length > 0 && !isTopic(c));
  if (others.some((c) => EXTRA_QUESTION.test(c))) return null;
  return hits[0]!;
}

type LocationInfo = {
  name: string;
  address?: string | null;
  googleMapsUrl?: string | null;
  appleMapsUrl?: string | null;
};

export function renderLocationAnswer(locations: LocationInfo[]): string | null {
  const useful = locations.filter((l) => l.address || l.googleMapsUrl || l.appleMapsUrl);
  if (useful.length === 0) return null;
  const blocks = useful.slice(0, 6).map((l) => {
    const google = shortMapUrl(l.googleMapsUrl);
    const apple = shortMapUrl(l.appleMapsUrl);
    return [
      `📍 ${l.name}`,
      l.address ? `🧭 ${l.address}` : null,
      google ? `🗺️ Google Maps: ${google}` : null,
      apple ? `🍎 Apple Maps: ${apple}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  });
  const intro = useful.length === 1 ? "Claro, aquí te comparto nuestra ubicación:" : "Claro, estas son nuestras ubicaciones:";
  return `${intro}\n\n${blocks.join("\n\n")}`;
}

type TeamInfo = { name: string; specialty?: string | null };

export function renderTeamAnswer(team: TeamInfo[]): string | null {
  if (team.length === 0) return null;
  const lines = team.slice(0, 20).map((p) => `• ${p.name}${p.specialty ? ` — ${p.specialty}` : ""}`);
  return `Con gusto, este es nuestro equipo:\n\n${lines.join("\n")}`;
}

type CatalogInfo = { name: string; category?: string | null };

/** Solo nombres: los precios y detalles de cada uno los manda el sistema cuando el cliente elige uno. */
export function renderServicesAnswer(items: CatalogInfo[]): string | null {
  const names = [...new Set(items.map((i) => i.name.trim()).filter(Boolean))];
  if (names.length === 0) return null;
  const shown = names.slice(0, 20);
  const more = names.length > shown.length ? `\n…y ${names.length - shown.length} más.` : "";
  return `Esto es lo que manejamos:\n\n${shown.map((n) => `• ${n}`).join("\n")}${more}\n\nDime cuál te interesa y te comparto los detalles.`;
}
