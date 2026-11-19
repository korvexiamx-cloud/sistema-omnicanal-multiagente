/** Tope de un mensaje del chat de equipo. */
export const TEAM_CHAT_MAX_LEN = 2000;

/**
 * Deja el texto listo para guardar: sin espacios sobrantes, con a lo más una
 * línea en blanco seguida y acotado. `null` si no queda nada que mandar.
 */
export function normalizeChatBody(raw: string): string | null {
  const t = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, TEAM_CHAT_MAX_LEN)
    .trim();
  return t === "" ? null : t;
}

export type ChatMember = {
  userId: string;
  name: string;
  /** Foto de perfil (null = iniciales). */
  photoUrl?: string | null;
  /** Nombre de su rol (Manager, Soporte…). */
  roleName?: string | null;
  /** Tuvo la app abierta hace menos de {@link ONLINE_WINDOW_MS}. */
  online?: boolean;
};

/** «En línea» = la app avisó que sigue abierta en los últimos 2 minutos (latido cada minuto). */
export const ONLINE_WINDOW_MS = 2 * 60_000;

/** Objetos del CRM que se pueden adjuntar como referencia a un mensaje. */
export const CHAT_REF_TYPES = ["task", "ticket", "invoice", "receipt", "product", "location"] as const;
export type ChatRefType = (typeof CHAT_REF_TYPES)[number];
export type ChatRef = { type: ChatRefType; id: string };

export const CHAT_REF_LABEL: Record<ChatRefType, string> = {
  task: "Tarea",
  ticket: "Ticket",
  invoice: "Factura",
  receipt: "Recibo",
  product: "Producto",
  location: "Ubicación",
};

/** Página de permisos que da derecho a ver (y por tanto a referenciar) cada tipo. */
export const CHAT_REF_PAGE: Record<ChatRefType, string> = {
  task: "tasks",
  ticket: "tickets",
  invoice: "invoicing",
  receipt: "invoicing",
  product: "catalog",
  // Los lugares dados de alta son información del negocio: basta con poder usar el chat.
  location: "team-chat",
};

/** Comandos con «/» que abren el selector de cada referencia. */
export const SLASH_COMMANDS: { cmd: string; type: ChatRefType; label: string; hint: string }[] = [
  { cmd: "tarea", type: "task", label: "/tarea", hint: "Adjuntar una tarea" },
  { cmd: "ticket", type: "ticket", label: "/ticket", hint: "Adjuntar un ticket" },
  { cmd: "factura", type: "invoice", label: "/factura", hint: "Adjuntar una factura" },
  { cmd: "recibo", type: "receipt", label: "/recibo", hint: "Adjuntar un recibo" },
  { cmd: "producto", type: "product", label: "/producto", hint: "Compartir un producto o servicio" },
  { cmd: "ubicacion", type: "location", label: "/ubicacion", hint: "Compartir la ficha de un lugar" },
];

export const CHAT_MAX_REFS = 5;
export const CHAT_MAX_FILES = 4;

/** Tarjeta de una referencia, ya resuelta para QUIEN la mira (sin datos que su rol no puede ver). */
export type ChatRefCard = {
  type: ChatRefType;
  id: string;
  title: string;
  subtitle: string | null;
  status: string | null;
  href: string | null;
  /** Su rol no ve esa sección: solo se muestra el tipo. */
  restricted?: boolean;
  /** El objeto ya no existe. */
  missing?: boolean;
  /** Foto del producto (ruta autenticada), si tiene. */
  imageUrl?: string | null;
  /** El enlace sale de la app (mapa de un lugar): se abre en otra pestaña. */
  external?: boolean;
};

export type ChatAttachment = {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: "image" | "video" | "file";
  /** Ruta autenticada que sirve el archivo (solo miembros del equipo). */
  url: string;
};

/** ¿El cursor está escribiendo un comando «/…»? («/ti» → query «ti»). Solo al inicio o tras un espacio. */
export function findSlashContext(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)\/([\p{L}]*)$/u.exec(before);
  if (!m) return null;
  const query = m[2]!;
  return { start: before.length - query.length - 1, query };
}

const MENTION_RE = /@([\p{L}\p{N}_.-]+)/gu;
/** "@todos" avisa a todo el equipo. */
const EVERYONE = new Set(["todos", "todas", "all", "everyone", "equipo", "team"]);

/** Sin acentos ni mayúsculas, para que "@JOSÉ" encuentre a "Jose". */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * A quién se nombra con @ en el mensaje. Se reconoce el primer nombre ("@juan"),
 * el nombre completo pegado ("@juanperez", "@juan_perez", "@juan.perez") y
 * "@todos". Ignora mayúsculas y acentos; nunca incluye al autor. Si dos personas
 * comparten primer nombre, a las dos les llega el aviso. El texto exacto del
 * mensaje no cambia.
 */
export function extractMentions(
  body: string,
  members: ChatMember[],
  authorUserId: string
): string[] {
  const found = new Set<string>();
  for (const m of body.matchAll(MENTION_RE)) {
    const token = fold(m[1]!.replace(/[._-]+$/, ""));
    if (!token) continue;
    if (EVERYONE.has(token)) {
      for (const member of members) found.add(member.userId);
      continue;
    }
    for (const member of members) {
      const words = fold(member.name).trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;
      const candidates = new Set([
        words[0]!,
        words.join(""),
        words.join("_"),
        words.join("."),
        words.join("-"),
      ]);
      if (candidates.has(token)) found.add(member.userId);
    }
  }
  found.delete(authorUserId);
  return [...found];
}

/**
 * ¿El cursor está escribiendo una @mención? Devuelve dónde empieza la "@" y lo
 * que se lleva escrito después ("@ju" → query "ju"). null si no.
 */
export function findMentionContext(
  text: string,
  caret: number
): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([\p{L}\p{N}_.-]*)$/u.exec(before);
  if (!m) return null;
  const query = m[2]!;
  return { start: before.length - query.length - 1, query };
}

/**
 * Lo que se escribe tras la "@" para nombrar a alguien: su primer nombre; pero
 * si otra persona del equipo comparte ese primer nombre, el nombre completo
 * unido con "_" (@Juan_Pérez) para avisar solo a esa persona.
 */
export function mentionToken(member: ChatMember, members: ChatMember[]): string {
  const words = member.name.trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? member.name;
  const sameFirst = members.filter(
    (m) => m.userId !== member.userId && fold(m.name.trim().split(/\s+/)[0] ?? "") === fold(first)
  );
  return sameFirst.length > 0 ? words.join("_") : first;
}

export type MentionOption = {
  key: string;
  /** Texto que se muestra en la lista. */
  label: string;
  /** Lo que se inserta tras la "@". */
  token: string;
  /** Aclaración opcional (p. ej. "Avisar a todo el equipo"). */
  hint?: string;
};

/** Sugerencias para el menú de @: el equipo completo ("@todos") y los miembros que coinciden. */
export function mentionOptions(
  members: ChatMember[],
  query: string,
  selfUserId: string,
  limit = 6
): MentionOption[] {
  const q = fold(query);
  const matches = (name: string) =>
    q === "" ||
    fold(name)
      .split(/\s+/)
      .some((w) => w.startsWith(q)) ||
    fold(name).includes(q);
  const options: MentionOption[] = [];
  if (q === "" || "todos".startsWith(q)) {
    options.push({ key: "@todos", label: "@todos", token: "todos", hint: "Avisar a todo el equipo" });
  }
  for (const m of members
    .filter((m) => m.userId !== selfUserId && matches(m.name))
    .sort((a, b) => a.name.localeCompare(b.name, "es"))) {
    options.push({ key: m.userId, label: m.name, token: mentionToken(m, members) });
  }
  return options.slice(0, limit);
}

export type TeamChatRoom = {
  teamId: string;
  /** En un mensaje privado, el nombre de la otra persona. */
  name: string;
  /** Foto del equipo (null = iniciales). */
  photoUrl?: string | null;
  /** Mensaje privado 1 a 1: la otra persona. Ausente en los equipos. */
  direct?: ChatMember;
  memberCount: number;
  unread: number;
  /** Mensajes sin leer que te mencionan con @. */
  mentions: number;
  last: { body: string; authorName: string | null; createdAt: string } | null;
};

export type TeamChatMessage = {
  id: string;
  teamId: string;
  authorUserId: string | null;
  authorName: string | null;
  /** Foto de perfil del autor (null = iniciales). */
  authorPhotoUrl?: string | null;
  body: string;
  /** A quiénes se nombró con @ (para resaltar el mensaje a quien le toca). */
  mentionedUserIds: string[];
  /** Referencias a tareas, tickets, facturas y recibos, resueltas para quien mira. */
  refs?: ChatRefCard[];
  attachments?: ChatAttachment[];
  createdAt: string;
};
