import {
  Activity,
  MessageCircle,
  Wrench,
  Palette,
  Inbox,
  Kanban,
  LayoutDashboard,
  LifeBuoy,
  Plug,
  Receipt,
  Shield,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import { utilitiesFor } from "@/lib/business-types";

/**
 * Menú lateral: UNA sola estructura. Agregar un módulo = agregar una línea en
 * la sección que le toque (con su `when` si no es para todos); el componente
 * no cambia.
 */

/** Contador en vivo que se muestra junto al ítem (la lógica vive en `AppNav`). */
type NavBadge = "inbox" | "comments" | "team" | "ayudame" | "atiendelo" | "tickets" | "tasks" | "comercial" | "comunicacion" | "soporte";

/** Quién ve qué: rol y banderas de la instancia, resueltos en el servidor. */
export type NavContext = {
  /** Páginas que el rol de la persona puede ver (024). */
  pages: ReadonlySet<string>;
  manager: boolean;
  superAdmin: boolean;
  agenda: boolean;
  pagos: boolean;
  bulkMessages: boolean;
  lab: boolean;
  comments: boolean;
  /** Chat de Soporte con el operador (`PLATFORM_SUPPORT`); apagado en instancias dedicadas. */
  support: boolean;
  /** Panel de administración integrado (`/admin/*`): súper-admin y `PLATFORM_ADMIN_API` encendido. */
  adminPanel: boolean;
  /** Canales encendidos para este negocio (instagram, messenger, telegram…). */
  channels: ReadonlySet<string>;
};

export type NavItem = {
  /** Página de permisos (`lib/permissions.ts`) que lo gobierna; sin ella lo ve cualquiera. */
  page?: string;
  /** Alternativas: el renglón también se ve si el rol tiene cualquiera de estas páginas (secciones con pestañas). */
  anyPage?: string[];
  href: string;
  label: string;
  icon: typeof Inbox;
  badge?: NavBadge;
  /** Sin `when` = lo ve cualquier rol. */
  when?: (ctx: NavContext) => boolean;
  /** false = sigue accesible aunque la organización no tenga plan (Mi plan, App de Meta). */
  lockable?: boolean;
  /** Canal que aún no existe: se pinta con la insignia «PRONTO». */
  soon?: boolean;
};

type NavSection = {
  id: string;
  /** Encabezado en mono mayúsculas: «COMUNICACIÓN». */
  label: string;
  items: NavItem[];
};

/** Suelto, arriba de las secciones. */
export const NAV_TOP: NavItem[] = [
  { page: "dashboard", href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
];

/** Orden por uso: de lo que más se abre (mensajes, clientes, cobros) a lo que menos (equipo, cuenta). */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: "comunicacion",
    label: "Mensajes",
    items: [
      // Bandeja, Chat de equipo, Comentarios y Mensajería masiva viven como pestañas de /comunicacion/* (layout de la sección).
      { page: "inbox", anyPage: ["team-chat", "comments", "bulk-messages"], href: "/comunicacion", label: "Conversaciones", icon: Inbox, badge: "comunicacion" },
    ],
  },
  {
    id: "comercial",
    label: "Clientes",
    items: [
      // Pipeline, Contactos, Tickets, Citas, Tareas, Informes y Etiquetas viven como pestañas de /comercial/* (layout de la sección).
      { page: "pipeline", anyPage: ["contacts", "tickets", "bookings", "tasks", "informes", "tags"], href: "/comercial", label: "Seguimiento", icon: Kanban, badge: "comercial" },
    ],
  },
  {
    id: "contabilidad",
    label: "Contabilidad",
    items: [
      // Recibos, Pagos y Reportes viven como pestañas de /contabilidad/* (layout de la sección).
      { page: "invoicing", href: "/contabilidad/recibos", label: "Recibos", icon: Receipt },
    ],
  },
  {
    id: "inteligencia",
    label: "Agente de IA",
    items: [
      // Agente, Laboratorio, Proveedor de IA y Automatizaciones viven como pestañas de /inteligencia/* (layout de la sección).
      { page: "agent", href: "/inteligencia/agente", label: "Asistente", icon: Sparkles },
    ],
  },
  {
    id: "canales",
    label: "Canales",
    items: [
      // WhatsApp, Instagram, Messenger, Telegram, etc. viven como pestañas de /canales/* (layout de la sección).
      { page: "settings-channels", href: "/canales/whatsapp", label: "Conexiones", icon: MessageCircle },
      { href: "/admin/meta", label: "App de Meta", icon: Plug, when: (c) => c.superAdmin, lockable: false },
    ],
  },
  {
    id: "negocio",
    label: "Negocio",
    items: [
      // Marca, Plantillas, Agenda y Métodos de pago viven como pestañas de /negocio/* (layout de la sección).
      { page: "settings-company", href: "/negocio", label: "Ajustes", icon: Palette },
    ],
  },
  {
    id: "equipo",
    label: "Equipo",
    items: [
      // Administración agrupa Miembros, Roles y permisos y Bitácora como pestañas (/equipo/*).
      { page: "settings-team", href: "/equipo/miembros", label: "Usuarios", icon: Users },
    ],
  },
  {
    id: "cuenta",
    label: "Cuenta",
    items: [
      { page: "profile", href: "/profile", label: "Mi perfil", icon: UserRound },
      // Administración de clientes del operador (planes, cobros, soporte, solicitudes): solo súper-admin.
      { href: "/admin/clients", label: "Administración", icon: Shield, when: (c) => c.adminPanel, lockable: false },
      { page: "account", href: "/account", label: "Mi plan", icon: Activity, when: (c) => !c.superAdmin, lockable: false },
      // Chat con el equipo del operador (lo contesta el administrador); lo ve toda la gente del negocio.
      { href: "/soporte", label: "Soporte", icon: LifeBuoy, badge: "soporte", when: (c) => !c.superAdmin && c.support, lockable: false },
    ],
  },
];

/**
 * Secciones del menú de ESTE negocio: las fijas y, justo debajo de «Agente de IA», UTILIDADES (un solo ítem: las
 * herramientas del giro que eligió en Negocio → Marca son pestañas de /utilidades/*). Sin giro (NULL), o con un giro sin
 * utilidades, no hay sección y el menú es exactamente `NAV_SECTIONS`. Cada utilidad es un formato de Informes, así que
 * la ve quien ve la página «informes».
 */
export function navSections(businessType: string | null | undefined): NavSection[] {
  if (utilitiesFor(businessType).length === 0) return NAV_SECTIONS;
  const section: NavSection = {
    id: "utilidades",
    label: "Utilidades",
    items: [{ page: "informes", href: "/utilidades", label: "Herramientas", icon: Wrench }],
  };
  const at = NAV_SECTIONS.findIndex((s) => s.id === "inteligencia");
  return [...NAV_SECTIONS.slice(0, at + 1), section, ...NAV_SECTIONS.slice(at + 1)];
}

/** ¿Esta ruta pertenece al ítem? (misma regla que usaba el menú plano). */
export function isActiveHref(pathname: string, href: string): boolean {
  if (href === "/comunicacion") return pathname === "/comunicacion" || pathname.startsWith("/comunicacion/");
  if (href === "/comercial") return pathname === "/comercial" || pathname.startsWith("/comercial/");
  if (href === "/contabilidad/recibos") return pathname === "/contabilidad" || pathname.startsWith("/contabilidad/");
  if (href === "/inteligencia/agente") return pathname === "/inteligencia" || pathname.startsWith("/inteligencia/");
  if (href === "/canales/whatsapp") return pathname === "/canales" || pathname.startsWith("/canales/");
  // Administración y Configuración (Negocio) quedan activas en todas sus pestañas.
  if (href === "/negocio") return pathname === "/negocio" || pathname.startsWith("/negocio/");
  if (href === "/equipo/miembros") return pathname === "/equipo" || pathname.startsWith("/equipo/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Título de una página según el menú (la ruta más específica que coincida); lo usa `RoutedPageShell`. */
export function navTitleForPath(pathname: string): string | null {
  if (pathname === "/utilidades" || pathname.startsWith("/utilidades/")) return "Utilidades";
  let best: { label: string; len: number } | null = null;
  for (const it of [...NAV_TOP, ...NAV_SECTIONS.flatMap((s) => s.items)]) {
    if (isActiveHref(pathname, it.href) && (!best || it.href.length > best.len)) best = { label: it.label, len: it.href.length };
  }
  return best?.label ?? null;
}
