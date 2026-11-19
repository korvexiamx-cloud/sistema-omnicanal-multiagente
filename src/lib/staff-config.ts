import { z } from "zod";
import type { PageId } from "@/lib/permissions";

/**
 * Modo staff por casillas: qué le puede preguntar el equipo al agente y qué contesta, sin escribir un prompt.
 *
 * Cada «tema» es una consulta de solo lectura con datos reales del negocio (citas, clientes nuevos, catálogo…).
 * El negocio elige cuáles están activas, con qué palabras se piden y cómo se redacta la respuesta (un texto con
 * {variables}). El CÓDIGO reconoce el tema, trae los datos y arma la respuesta: el modelo no interviene.
 *
 * Módulo puro (sin BD ni red): lo usan el pipeline, la API, la pantalla y las pruebas.
 */

export type StaffTopicId =
  | "resumen_dia"
  | "mis_citas"
  | "citas_hoy"
  | "citas_manana"
  | "clientes_nuevos"
  | "clientes_activos"
  | "sin_responder"
  | "cobros_pendientes"
  | "mis_tareas"
  | "tickets_abiertos"
  | "servicios"
  | "tareas_equipo"
  | "tareas_vencidas"
  | "etiquetas"
  | "etiqueta_contactos"
  | "macros"
  | "cobrado_mes"
  | "recibos_recientes"
  | "facturas_pendientes"
  | "tratos_etapa";

export type StaffTopicDef = {
  id: StaffTopicId;
  label: string;
  hint: string;
  /** Variables que se pueden usar en la respuesta, como {lista}. */
  variables: string[];
  defaultKeywords: string[];
  defaultTemplate: string;
  /** Qué se pone en {lista} cuando no hay nada que mostrar. */
  empty: string;
  /**
   * Datos INTERNOS del negocio: solo los consulta quien tiene esta página en su rol (Roles y permisos). Sin esto,
   * cualquier miembro del equipo puede pedirlos. Quien no tiene la página recibe un aviso de permiso, nunca los datos.
   */
  requires?: PageId;
};

/** Orden = prioridad: «mis citas» antes que «citas de hoy». */
export const STAFF_TOPICS: StaffTopicDef[] = [
  {
    id: "resumen_dia",
    label: "Resumen del día",
    hint: "Citas de hoy, clientes nuevos, chats sin responder y cobros pendientes, en un solo mensaje.",
    variables: ["fecha", "citas", "nuevos", "sin_responder", "pendientes"],
    defaultKeywords: ["resumen del dia", "resumen de hoy", "como vamos", "como va el dia", "resumen"],
    defaultTemplate:
      "📊 Resumen de hoy ({fecha})\n📅 Citas: {citas}\n🆕 Clientes nuevos (24 h): {nuevos}\n💬 Chats sin responder: {sin_responder}\n💳 Cobros pendientes: {pendientes}",
    empty: "",
  },
  {
    id: "mis_citas",
    label: "Mis citas de hoy",
    hint: "Las citas de hoy de quien pregunta.",
    variables: ["nombre", "fecha", "lista", "total"],
    defaultKeywords: ["mis citas", "mi agenda", "que tengo hoy", "mis clientes de hoy"],
    defaultTemplate: "📅 {nombre}, tus citas de hoy ({fecha}):\n{lista}",
    empty: "No tienes citas para hoy.",
  },
  {
    id: "citas_hoy",
    label: "Citas de hoy (todo el negocio)",
    hint: "Todas las citas de hoy.",
    variables: ["fecha", "lista", "total"],
    defaultKeywords: ["citas de hoy", "citas hoy", "agenda de hoy", "agenda hoy", "que citas hay", "citas del dia"],
    defaultTemplate: "📅 Citas de hoy ({fecha}) — {total}:\n{lista}",
    empty: "No hay citas para hoy.",
  },
  {
    id: "citas_manana",
    label: "Citas de mañana",
    hint: "Todas las citas de mañana.",
    variables: ["fecha", "lista", "total"],
    defaultKeywords: ["citas de manana", "citas manana", "agenda de manana", "agenda manana"],
    defaultTemplate: "📅 Citas de mañana ({fecha}) — {total}:\n{lista}",
    empty: "No hay citas para mañana.",
  },
  {
    id: "clientes_nuevos",
    label: "Clientes nuevos (últimas 24 h)",
    hint: "Quién escribió por primera vez en el último día.",
    variables: ["lista", "total"],
    defaultKeywords: ["clientes nuevos", "nuevos clientes", "leads nuevos", "prospectos nuevos", "quien escribio", "quienes escribieron"],
    defaultTemplate: "🆕 Clientes nuevos en las últimas 24 h ({total}):\n{lista}",
    empty: "No hay clientes nuevos en las últimas 24 h.",
  },
  {
    id: "clientes_activos",
    label: "Clientes activos",
    hint: "Cuántos clientes ya compraron o están ganados.",
    variables: ["total"],
    defaultKeywords: ["clientes activos", "cuantos clientes", "clientes ganados"],
    defaultTemplate: "✅ Tienes {total} clientes activos.",
    empty: "",
  },
  {
    id: "sin_responder",
    label: "Chats sin responder",
    hint: "Conversaciones donde el último mensaje es del cliente y nadie ha contestado (los más antiguos primero).",
    variables: ["lista", "total"],
    defaultKeywords: ["sin responder", "pendientes de contestar", "chats pendientes", "quien esta esperando", "mensajes pendientes"],
    defaultTemplate: "💬 Chats sin responder ({total}):\n{lista}",
    empty: "💬 No hay chats sin responder. ¡Todo al día!",
  },
  {
    id: "cobros_pendientes",
    label: "Cobros pendientes",
    hint: "Links de cobro enviados que todavía no se pagan.",
    variables: ["lista", "total"],
    defaultKeywords: ["cobros pendientes", "pagos pendientes", "quien debe", "links pendientes", "por cobrar"],
    defaultTemplate: "💳 Cobros pendientes ({total}):\n{lista}",
    empty: "💳 No hay cobros pendientes.",
  },
  {
    id: "mis_tareas",
    label: "Mis tareas pendientes",
    hint: "Las tareas pendientes o en proceso asignadas a quien pregunta.",
    variables: ["nombre", "lista", "total"],
    defaultKeywords: ["mis tareas", "que tengo pendiente", "mis pendientes", "tareas pendientes"],
    defaultTemplate: "📝 {nombre}, tus tareas pendientes ({total}):\n{lista}",
    empty: "📝 No tienes tareas pendientes.",
  },
  {
    id: "tickets_abiertos",
    label: "Tickets abiertos",
    hint: "Tickets de soporte abiertos o en proceso, los más urgentes primero.",
    variables: ["lista", "total"],
    defaultKeywords: ["tickets abiertos", "tickets pendientes", "quejas abiertas", "tickets"],
    defaultTemplate: "🎫 Tickets abiertos ({total}):\n{lista}",
    empty: "🎫 No hay tickets abiertos.",
  },
  {
    id: "servicios",
    label: "Servicios y catálogo",
    hint: "Lo que ofrece el negocio, con su precio.",
    variables: ["lista", "total"],
    defaultKeywords: ["servicios", "catalogo", "tratamientos", "precios", "que manejamos"],
    defaultTemplate: "🛍️ Esto es lo que manejamos ({total}):\n{lista}",
    empty: "El catálogo está vacío.",
  },
  {
    id: "tareas_equipo",
    label: "Tareas del equipo",
    hint: "Las tareas pendientes o en proceso de todo el equipo, con su responsable. Solo para quien ve Tareas.",
    variables: ["lista", "total"],
    defaultKeywords: ["tareas del equipo", "tareas de todos", "tareas del negocio", "tareas abiertas"],
    defaultTemplate: "📝 Tareas del equipo ({total}):\n{lista}",
    empty: "📝 No hay tareas pendientes en el equipo.",
    requires: "tasks",
  },
  {
    id: "tareas_vencidas",
    label: "Tareas vencidas",
    hint: "Tareas pendientes cuya fecha ya pasó, con su responsable. Solo para quien ve Tareas.",
    variables: ["lista", "total"],
    defaultKeywords: ["tareas vencidas", "tareas atrasadas", "que esta vencido", "vencidas"],
    defaultTemplate: "⏰ Tareas vencidas ({total}):\n{lista}",
    empty: "⏰ No hay tareas vencidas. ¡Todo al día!",
    requires: "tasks",
  },
  {
    id: "etiquetas",
    label: "Etiquetas",
    hint: "Las etiquetas del negocio y cuántos contactos tiene cada una. Solo para quien ve Etiquetas.",
    variables: ["lista", "total"],
    defaultKeywords: ["etiquetas", "cuantos por etiqueta", "mis etiquetas"],
    defaultTemplate: "🏷️ Etiquetas ({total}):\n{lista}",
    empty: "🏷️ Todavía no hay etiquetas.",
    requires: "tags",
  },
  {
    id: "etiqueta_contactos",
    label: "Contactos con una etiqueta",
    hint: "Quién tiene una etiqueta, por ejemplo «contactos con etiqueta VIP». Solo para quien ve Etiquetas.",
    variables: ["nombre", "lista", "total"],
    defaultKeywords: ["con etiqueta", "con la etiqueta", "etiqueta de"],
    defaultTemplate: "🏷️ Contactos con la etiqueta «{nombre}» ({total}):\n{lista}",
    empty: "🏷️ No encontré esa etiqueta o no tiene contactos. Pregúntame «etiquetas» para ver las que hay.",
    requires: "tags",
  },
  {
    id: "macros",
    label: "Macros disponibles",
    hint: "Las macros del negocio y cuántos pasos tiene cada una (solo se consultan, no se ejecutan). Solo para quien ve Automatizaciones.",
    variables: ["lista", "total"],
    defaultKeywords: ["macros", "mis macros", "que macros hay"],
    defaultTemplate: "⚡ Macros ({total}):\n{lista}",
    empty: "⚡ Todavía no hay macros.",
    requires: "settings-automations",
  },
  {
    id: "cobrado_mes",
    label: "Cobrado del mes",
    hint: "Lo cobrado en el mes (links de pago pagados y pagos manuales). Solo para quien ve Pagos.",
    variables: ["fecha", "lista", "total"],
    defaultKeywords: ["cobrado del mes", "cuanto se cobro", "cuanto hemos cobrado", "ingresos del mes", "ventas del mes"],
    defaultTemplate: "💰 Cobrado en {fecha}:\n{lista}",
    empty: "💰 Todavía no hay cobros registrados este mes.",
    requires: "payments",
  },
  {
    id: "recibos_recientes",
    label: "Recibos y facturas recientes",
    hint: "Los últimos recibos y facturas emitidos. Solo para quien ve Recibos.",
    variables: ["lista", "total"],
    defaultKeywords: ["ultimos recibos", "ultimas facturas", "recibos recientes", "facturas recientes"],
    defaultTemplate: "🧾 Últimos recibos y facturas:\n{lista}",
    empty: "🧾 Todavía no hay recibos ni facturas.",
    requires: "invoicing",
  },
  {
    id: "facturas_pendientes",
    label: "Recibos y facturas sin pagar",
    hint: "Recibos y facturas emitidos que siguen pendientes de pago. Solo para quien ve Recibos.",
    variables: ["lista", "total"],
    defaultKeywords: ["facturas pendientes", "recibos pendientes", "facturas sin pagar", "recibos sin pagar"],
    defaultTemplate: "🧾 Recibos y facturas sin pagar ({total}):\n{lista}",
    empty: "🧾 No hay recibos ni facturas sin pagar.",
    requires: "invoicing",
  },
  {
    id: "tratos_etapa",
    label: "Tratos por etapa",
    hint: "Cuántos tratos hay en cada etapa del pipeline. Solo para quien ve Pipeline.",
    variables: ["lista", "total"],
    defaultKeywords: ["tratos por etapa", "como va el pipeline", "estado del pipeline", "tratos abiertos"],
    defaultTemplate: "📈 Tratos por etapa:\n{lista}",
    empty: "📈 Todavía no hay tratos en el pipeline.",
    requires: "pipeline",
  },
];

const topicIds = STAFF_TOPICS.map((t) => t.id) as [StaffTopicId, ...StaffTopicId[]];

const staffTopicConfigSchema = z.object({
  enabled: z.boolean().default(true),
  keywords: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  template: z.string().max(1500).optional(),
});

export const staffConfigSchema = z.object({
  /** «model»: lo que no esté en las casillas lo contesta el asistente; «fixed»: se dice qué se puede preguntar. */
  fallback: z.enum(["model", "fixed"]).default("model"),
  topics: z.record(z.enum(topicIds), staffTopicConfigSchema).default({}),
  /**
   * Qué consultas puede hacer cada equipo (llave = id del equipo). Un equipo que no aparece usa lo general de `topics`.
   * Un valor es la lista completa de consultas permitidas a ese equipo.
   */
  teams: z.record(z.string().min(1).max(80), z.array(z.enum(topicIds))).default({}),
  /** Lo mismo por persona (llave = id de su perfil `agenda_professional`); gana sobre el equipo. */
  people: z.record(z.string().min(1).max(80), z.array(z.enum(topicIds))).default({}),
});

export type StaffConfig = z.infer<typeof staffConfigSchema>;

export const DEFAULT_STAFF_CONFIG: StaffConfig = { fallback: "model", topics: {}, teams: {}, people: {} };

/** Normaliza lo guardado (o null) a una configuración completa y segura. */
export function parseStaffConfig(raw: unknown): StaffConfig {
  const r = staffConfigSchema.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_STAFF_CONFIG;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Qué consultas puede hacer una persona: lo suyo si el negocio la personalizó; si no, lo de sus equipos (la unión de
 * los equipos personalizados a los que pertenece); si tampoco, lo general. Devuelve la configuración con ESO aplicado
 * en `enabled`, así el resto del flujo (`matchStaffTopics`, `staffHelpText`) no cambia.
 */
export function configForPerson(config: StaffConfig, who: { proId?: string | null; teamIds?: string[] }): StaffConfig {
  const own = who.proId ? config.people[who.proId] : undefined;
  let allowed: Set<string> | null = own ? new Set(own) : null;
  if (!allowed) {
    const sets = (who.teamIds ?? []).flatMap((t) => (config.teams[t] ? [config.teams[t]!] : []));
    if (sets.length > 0) allowed = new Set(sets.flat());
  }
  if (!allowed) return config;
  const topics: StaffConfig["topics"] = { ...config.topics };
  for (const def of STAFF_TOPICS) topics[def.id] = { ...(topics[def.id] ?? {}), enabled: allowed.has(def.id) };
  return { ...config, topics };
}

export function topicEnabled(config: StaffConfig, id: StaffTopicId): boolean {
  return config.topics[id]?.enabled ?? true;
}

export function topicKeywords(config: StaffConfig, def: StaffTopicDef): string[] {
  const own = config.topics[def.id]?.keywords;
  return own && own.length > 0 ? own : def.defaultKeywords;
}

export function topicTemplate(config: StaffConfig, def: StaffTopicDef): string {
  const own = config.topics[def.id]?.template?.trim();
  return own ? own : def.defaultTemplate;
}

/**
 * Temas que pide el mensaje (en el orden de la lista). Solo mensajes cortos: una conversación larga o una
 * pregunta abierta la atiende el asistente (si el negocio lo dejó activo). «mis citas» gana sobre «citas de hoy».
 */
export function matchStaffTopics(text: string | null | undefined, config: StaffConfig): StaffTopicDef[] {
  if (!text) return [];
  const t = norm(text);
  if (!t || t.length > 90) return [];
  const hits = STAFF_TOPICS.filter(
    (def) => topicEnabled(config, def.id) && topicKeywords(config, def).some((k) => norm(k) && t.includes(norm(k)))
  );
  // «mis citas» ya es una versión de «citas de hoy»: no se responde dos veces lo mismo.
  const ids = new Set(hits.map((h) => h.id));
  return hits.filter((h) => !(h.id === "citas_hoy" && ids.has("mis_citas")));
}

/**
 * ¿Puede esta persona hacer esta consulta? Las que no piden página las puede hacer cualquier miembro del equipo; las
 * internas (contabilidad, tareas del equipo…) solo quien tiene esa página en su rol. Sin acceso resuelto (la persona no
 * tiene cuenta en el CRM) NO se entregan datos internos: se niega por defecto.
 */
export function staffTopicAllowed(
  def: Pick<StaffTopicDef, "requires">,
  access: { full: boolean; pages: ReadonlySet<string> } | null
): boolean {
  if (!def.requires) return true;
  if (!access) return false;
  return access.full || access.pages.has(def.requires);
}

/**
 * Qué secciones del CRM hay que poder ver para que el asistente CON MODELO use cada bloque de datos del negocio. Las consultas
 * por casillas ya respetaban el permiso de la persona (`staffTopicAllowed`); el asistente libre no: un miembro sin acceso a Citas
 * o a Pipeline podía preguntar «¿qué clientes llegaron hoy?» y el modelo se lo listaba.
 */
export const STAFF_MODEL_BLOCK_PAGES = {
  bookings: "bookings",
  leads: "pipeline",
  clients: "contacts",
  catalog: "catalog",
} as const;

export function staffModelBlocksAllowed(
  access: { full: boolean; pages: ReadonlySet<string> } | null
): Record<keyof typeof STAFF_MODEL_BLOCK_PAGES, boolean> {
  return {
    bookings: staffTopicAllowed({ requires: STAFF_MODEL_BLOCK_PAGES.bookings }, access),
    leads: staffTopicAllowed({ requires: STAFF_MODEL_BLOCK_PAGES.leads }, access),
    clients: staffTopicAllowed({ requires: STAFF_MODEL_BLOCK_PAGES.clients }, access),
    catalog: staffTopicAllowed({ requires: STAFF_MODEL_BLOCK_PAGES.catalog }, access),
  };
}

/** La etiqueta (la de nombre más largo) cuyo nombre aparece en lo que escribió la persona; null si ninguna. */
export function pickTagFromText(tagNames: string[], text: string | null | undefined): string | null {
  if (!text) return null;
  const t = ` ${norm(text)} `;
  let best: string | null = null;
  for (const name of tagNames) {
    const n = norm(name);
    if (!n || !t.includes(` ${n} `)) continue;
    if (!best || n.length > norm(best).length) best = name;
  }
  return best;
}

export type StaffTopicData = {
  nombre?: string;
  fecha?: string;
  lista?: string[];
  total?: number;
  /** Variables propias del tema (p. ej. las cifras del «Resumen del día»). */
  extra?: Record<string, string | number>;
};

/** Rellena la respuesta del tema con los datos. Una variable sin dato queda vacía; nada se inventa. */
export function renderStaffAnswer(def: StaffTopicDef, config: StaffConfig, data: StaffTopicData): string {
  const lista = data.lista ?? [];
  const total = data.total ?? lista.length;
  // Sin nada que mostrar: el texto «vacío» del tema, en vez de una lista en blanco.
  if (total === 0 && def.empty && !data.extra) return def.empty;
  const values: Record<string, string> = {
    ...Object.fromEntries(Object.entries(data.extra ?? {}).map(([k, v]) => [k, String(v)])),
    nombre: data.nombre ?? "",
    fecha: data.fecha ?? "",
    lista: lista.length > 0 ? lista.map((l) => `• ${l}`).join("\n") : "",
    total: String(total),
  };
  return topicTemplate(config, def).replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "").trim();
}

/** Lo que se contesta cuando no entendió la pregunta y el negocio prefiere respuestas fijas. */
export function staffHelpText(config: StaffConfig): string {
  const enabled = STAFF_TOPICS.filter((d) => topicEnabled(config, d.id));
  if (enabled.length === 0) return "El modo staff no tiene consultas activas por ahora.";
  return `No entendí esa consulta. Puedes preguntarme:\n${enabled.map((d) => `• ${d.label} (por ejemplo: «${topicKeywords(config, d)[0]}»)`).join("\n")}`;
}
