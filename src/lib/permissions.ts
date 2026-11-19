/**
 * Roles y permisos configurables (024). UN catálogo central:
 *  - CAPABILITIES: lo que un rol «puede hacer» (acciones; se exigen en el servidor).
 *  - PAGES: las páginas del menú y de Ajustes con su interruptor de visibilidad por rol.
 *  - BUILTIN_ROLES: los roles base y sus valores iniciales (editables, salvo
 *    Propietario y Administrador).
 *
 * Ver una página y hacer una acción son permisos DISTINTOS: se puede ver Pagos
 * sin poder cobrar. Agregar una capacidad o una página = una línea aquí.
 */

export type CapabilityDef = { id: string; label: string; description: string };

export const CAPABILITIES = [
  { id: "company_config", label: "Configurar empresa", description: "Marca, plantillas y datos del negocio." },
  { id: "team", label: "Manejar equipo", description: "Crear y editar equipos (áreas) y repartir conversaciones." },
  { id: "ai_settings", label: "Ajustes de IA", description: "Proveedor, modelo y voz de la inteligencia artificial." },
  { id: "agent_catalog", label: "Administrar el Agente de IA y su Catálogo", description: "Comportamiento, conocimiento, etapas y catálogo." },
  { id: "channels", label: "Gestionar canales", description: "Conectar WhatsApp, Instagram, Messenger, Telegram e integraciones." },
  { id: "invoices", label: "Emitir facturas", description: "Crear y mandar facturas y cotizaciones." },
  { id: "payments", label: "Cobrar / pagos", description: "Crear links de cobro, cancelarlos y registrar pagos manuales." },
  { id: "tickets", label: "Manejar tickets", description: "Crear y atender tickets de soporte." },
  { id: "tasks", label: "Manejar tareas", description: "Crear y completar tareas del equipo." },
  { id: "messages", label: "Escribir mensajes", description: "Responder a clientes desde la Bandeja." },
  { id: "handoffs", label: "Tomar o devolver conversaciones", description: "Atender chats que la IA pasó a una persona." },
  { id: "contacts_edit", label: "Editar contactos", description: "Crear y modificar contactos y etiquetas." },
  { id: "contacts_block", label: "Bloquear contactos", description: "Bloquear y desbloquear contactos dentro del CRM (la IA y los envíos se detienen)." },
  { id: "pipeline_edit", label: "Editar pipeline", description: "Mover tratos y cambiar sus montos." },
  { id: "agenda_edit", label: "Editar agenda", description: "Agendar citas y editar su propia agenda." },
  { id: "agenda_edit_others", label: "Editar la agenda de otros miembros", description: "Cambiar el horario y las citas de cualquier persona." },
  { id: "bulk_messages", label: "Mensajería masiva", description: "Mandar una plantilla a varios contactos." },
  { id: "reports_view", label: "Ver reportes", description: "Reportes, dashboard y exportaciones." },
  { id: "reports_fill", label: "Llenar informes", description: "Crear y editar informes y expedientes con los formatos del negocio." },
  { id: "reports_templates", label: "Crear formatos de informes", description: "Diseñar los formatos que se llenan en Informes y borrar informes de otros." },
  { id: "audit_view", label: "Ver auditoría", description: "Consultar la bitácora de cambios." },
] as const satisfies readonly CapabilityDef[];

export type CapabilityId = (typeof CAPABILITIES)[number]["id"];
export const CAPABILITY_IDS = CAPABILITIES.map((c) => c.id) as CapabilityId[];

export type PageDef = {
  id: string;
  label: string;
  /** Grupo, igual que el menú lateral. */
  section: string;
  /** Rutas que cubre (la más larga que coincida decide). */
  hrefs: string[];
  /** true = solo Propietario y Administrador, y no se puede dar a otros roles. */
  reserved?: boolean;
  /** true = la página ya no existe en el producto: no se ofrece en Roles y permisos (el id se conserva por compatibilidad). */
  hidden?: boolean;
};

export const PAGE_SECTIONS = [
  { id: "inicio", label: "Inicio" },
  { id: "comunicacion", label: "Comunicación" },
  { id: "comercial", label: "Comercial" },
  { id: "contabilidad", label: "Contabilidad" },
  { id: "inteligencia", label: "Inteligencia" },
  { id: "canales", label: "Canales" },
  { id: "negocio", label: "Negocio" },
  { id: "equipo", label: "Equipo" },
  { id: "cuenta", label: "Cuenta" },
] as const;

export const PAGES = [
  { id: "dashboard", label: "Dashboard", section: "inicio", hrefs: ["/dashboard"] },
  { id: "inbox", label: "Bandeja", section: "comunicacion", hrefs: ["/comunicacion/bandeja", "/inbox"] },
  { id: "ayudame", label: "Ayúdame", section: "comunicacion", hrefs: ["/ayudame"], hidden: true },
  { id: "atiendelo", label: "Atiéndelo", section: "comunicacion", hrefs: ["/atiendelo"], hidden: true },
  { id: "team-chat", label: "Chat de equipo", section: "comunicacion", hrefs: ["/comunicacion/chat-de-equipo", "/team-chat"] },
  { id: "comments", label: "Redes sociales (comentarios)", section: "comunicacion", hrefs: ["/comunicacion/comentarios", "/comments"] },
  { id: "bulk-messages", label: "Mensajería masiva", section: "comunicacion", hrefs: ["/comunicacion/mensajeria-masiva", "/bulk-messages"] },
  { id: "pipeline", label: "Pipeline", section: "comercial", hrefs: ["/comercial/pipeline", "/pipeline"] },
  { id: "contacts", label: "Contactos", section: "comercial", hrefs: ["/comercial/contactos", "/contacts"] },
  { id: "tickets", label: "Tickets", section: "comercial", hrefs: ["/comercial/tickets", "/tickets"] },
  { id: "bookings", label: "Citas", section: "comercial", hrefs: ["/comercial/citas", "/bookings"] },
  { id: "tasks", label: "Tareas", section: "comercial", hrefs: ["/comercial/tareas", "/tasks"] },
  { id: "informes", label: "Informes", section: "comercial", hrefs: ["/comercial/informes", "/informes"] },
  { id: "tags", label: "Etiquetas", section: "comercial", hrefs: ["/comercial/etiquetas", "/tags"] },
  { id: "loyalty", label: "Tarjetas de cliente frecuente", section: "comercial", hrefs: ["/comercial/lealtad"] },
  { id: "invoicing", label: "Recibos", section: "contabilidad", hrefs: ["/contabilidad/recibos", "/invoicing"] },
  { id: "payments", label: "Pagos", section: "contabilidad", hrefs: ["/contabilidad/pagos", "/payments"] },
  { id: "reports", label: "Reportes", section: "contabilidad", hrefs: ["/contabilidad/reportes", "/reports"] },
  { id: "agent", label: "Agente de IA", section: "inteligencia", hrefs: ["/inteligencia/agente", "/inteligencia/documentos", "/inteligencia/imagenes", "/agent"] },
  { id: "catalog", label: "Productos / Catálogo", section: "negocio", hrefs: ["/negocio/catalogo", "/settings/catalog"] },
  { id: "lab", label: "Laboratorio", section: "inteligencia", hrefs: ["/inteligencia/laboratorio", "/lab"] },
  { id: "account", label: "Mi plan", section: "cuenta", hrefs: ["/account"] },
  { id: "profile", label: "Mi perfil", section: "cuenta", hrefs: ["/profile"] },
  { id: "settings-security", label: "Seguridad (mi cuenta)", section: "cuenta", hrefs: ["/profile/seguridad", "/cuenta/seguridad"] },
  {
    id: "settings-channels",
    label: "Conexión de canales",
    section: "canales",
    hrefs: [
      "/canales/whatsapp",
      "/canales/instagram",
      "/canales/messenger",
      "/canales/telegram",
      "/canales/correo",
      "/canales/anuncios",
    ],
  },
  { id: "settings-ai", label: "Proveedor de IA", section: "inteligencia", hrefs: ["/inteligencia/proveedor-ia"] },
  { id: "settings-company", label: "Configuración de empresa (Marca)", section: "negocio", hrefs: ["/negocio/marca"] },
  { id: "settings-templates", label: "Plantillas", section: "negocio", hrefs: ["/negocio/plantillas"] },
  { id: "settings-automations", label: "Automatizaciones", section: "inteligencia", hrefs: ["/inteligencia/automatizaciones"] },
  { id: "settings-payments", label: "Métodos de pago (conexión)", section: "negocio", hrefs: ["/negocio/metodos-de-pago"] },
  { id: "settings-agenda", label: "Agenda (ajustes)", section: "negocio", hrefs: ["/negocio/agenda"] },
  { id: "settings-audit", label: "Bitácora (auditoría)", section: "equipo", hrefs: ["/equipo/bitacora"] },
  { id: "settings-team", label: "Miembros", section: "equipo", hrefs: ["/equipo/miembros"], reserved: true },
  { id: "settings-roles", label: "Roles y permisos", section: "equipo", hrefs: ["/equipo/roles"], reserved: true },
] as const satisfies readonly PageDef[];

export type PageId = (typeof PAGES)[number]["id"];
export const PAGE_IDS = PAGES.map((p) => p.id) as PageId[];
export const RESERVED_PAGE_IDS = PAGES.filter((p) => "reserved" in p && p.reserved).map((p) => p.id) as PageId[];

export function pageForPath(pathname: string): PageDef | null {
  let best: { page: PageDef; len: number } | null = null;
  for (const p of PAGES as readonly PageDef[]) {
    for (const h of p.hrefs) {
      if ((pathname === h || pathname.startsWith(h + "/")) && (!best || h.length > best.len)) best = { page: p, len: h.length };
    }
  }
  return best?.page ?? null;
}

/* ----------------------------- roles base ----------------------------- */

type RoleKey = "owner" | "admin" | "manager" | "support" | "sales" | "user" | "member";

type BuiltinRole = {
  key: RoleKey;
  name: string;
  description: string;
  capabilities: CapabilityId[];
  pages: PageId[];
  /** Propietario y Administrador: todo y no editables. */
  locked: boolean;
};

const ALL_CAPS = CAPABILITY_IDS;
const ALL_PAGES = PAGE_IDS;

export const BUILTIN_ROLES: BuiltinRole[] = [
  {
    key: "owner",
    name: "Propietario",
    description: "Todo. No se puede editar ni quitar.",
    capabilities: ALL_CAPS,
    pages: ALL_PAGES,
    locked: true,
  },
  {
    key: "admin",
    name: "Administrador",
    description: "Todo, igual que el propietario (solo el propietario cambia roles de administrador).",
    capabilities: ALL_CAPS,
    pages: ALL_PAGES,
    locked: true,
  },
  {
    key: "manager",
    name: "Manager",
    description: "Opera al equipo, cobra y factura; sin configuración de empresa, canales ni IA.",
    capabilities: [
      "team",
      "invoices",
      "payments",
      "tickets",
      "tasks",
      "messages",
      "handoffs",
      "contacts_edit",
      "contacts_block",
      "pipeline_edit",
      "agenda_edit",
      "agenda_edit_others",
      "bulk_messages",
      "reports_view",
      "reports_fill",
      "reports_templates",
      "audit_view",
    ],
    pages: [
      "dashboard", "inbox", "ayudame", "atiendelo", "team-chat", "comments", "bulk-messages",
      "pipeline", "contacts", "tickets", "bookings", "tasks", "informes", "tags", "loyalty",
      "invoicing", "payments", "reports", "agent", "lab",
      "profile", "settings-security", "settings-automations", "settings-payments", "settings-agenda", "settings-audit",
    ],
    locked: false,
  },
  {
    key: "support",
    name: "Soporte",
    description: "Atiende clientes y tickets.",
    capabilities: ["tickets", "tasks", "messages", "handoffs", "contacts_edit", "reports_fill"],
    pages: [
      "dashboard", "contacts", "tickets", "tasks", "informes", "inbox", "comments", "bookings", "atiendelo",
      "invoicing", "payments", "reports", "profile", "team-chat", "settings-security",
    ],
    locked: false,
  },
  {
    key: "sales",
    name: "Ventas",
    description: "Pipeline, citas, cobros y difusión.",
    capabilities: ["invoices", "payments", "tasks", "contacts_edit", "pipeline_edit", "agenda_edit", "bulk_messages", "reports_fill"],
    pages: [
      "dashboard", "contacts", "tasks", "informes", "pipeline", "bookings", "bulk-messages", "loyalty",
      "invoicing", "payments", "reports", "profile", "team-chat", "settings-security",
    ],
    locked: false,
  },
  {
    key: "user",
    name: "Usuario",
    description: "Solo consulta.",
    capabilities: [],
    pages: [
      "dashboard", "contacts", "tickets", "tasks", "informes", "pipeline", "inbox", "comments", "bookings", "atiendelo",
      "invoicing", "payments", "reports", "profile", "team-chat", "settings-security",
    ],
    locked: false,
  },
  {
    // El rol «member» de siempre (en pantalla: Agente): conserva EXACTO el acceso que ya tenían estos usuarios.
    key: "member",
    name: "Agente",
    description: "Atiende conversaciones (el rol de siempre).",
    capabilities: ["messages", "handoffs", "contacts_edit", "pipeline_edit", "agenda_edit", "tickets", "tasks", "reports_fill"],
    pages: [
      "inbox", "atiendelo", "team-chat", "comments", "pipeline", "contacts", "bookings", "tasks", "informes", "tickets", "tags",
      "profile", "settings-security",
    ],
    locked: false,
  },
];

export function builtinRole(key: string): BuiltinRole | undefined {
  return BUILTIN_ROLES.find((r) => r.key === key);
}

/* ----------------------------- resolución ----------------------------- */

export type Access = {
  /** Propietario o administrador: todo. */
  full: boolean;
  capabilities: ReadonlySet<CapabilityId>;
  pages: ReadonlySet<PageId>;
  roleName: string;
};

const sanitizeCaps = (v: unknown): CapabilityId[] =>
  (Array.isArray(v) ? v : []).filter((x): x is CapabilityId => CAPABILITY_IDS.includes(x as CapabilityId));
const sanitizePages = (v: unknown): PageId[] =>
  (Array.isArray(v) ? v : []).filter((x): x is PageId => PAGE_IDS.includes(x as PageId) && !RESERVED_PAGE_IDS.includes(x as PageId));

const FULL_ACCESS: Access = {
  full: true,
  capabilities: new Set(CAPABILITY_IDS),
  pages: new Set(PAGE_IDS),
  roleName: "Propietario",
};

/** Acceso efectivo de un rol guardado (o el base si no hay fila). Los reservados nunca se otorgan. */
export function accessFromDefinition(
  baseRole: string,
  def: { name: string; capabilities: unknown; pages: unknown } | null
): Access {
  if (baseRole === "owner" || baseRole === "admin") {
    return { ...FULL_ACCESS, roleName: baseRole === "owner" ? "Propietario" : "Administrador" };
  }
  const fallback = builtinRole("member")!;
  const caps = def ? sanitizeCaps(def.capabilities) : fallback.capabilities;
  const pages = def ? sanitizePages(def.pages) : sanitizePages(fallback.pages);
  return {
    full: false,
    capabilities: new Set(caps),
    pages: new Set(pages),
    roleName: def?.name ?? fallback.name,
  };
}

/** Un rol sin ninguna capacidad de acción es de solo consulta. */
export const isReadOnlyRole = (caps: readonly string[]): boolean => caps.length === 0;
