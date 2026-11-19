"use client";

import { citasAlertText } from "@/lib/booking-now";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Check, Lock, LogOut, X } from "lucide-react";
import type { Branding } from "@/lib/branding";
import type { ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { signOut } from "@/lib/auth/client";
import { isManager, ROLE_LABEL } from "@/lib/roles";
import { useEvents } from "@/components/use-events";
import { notifyIncoming, useTabAlerts } from "@/components/use-tab-alerts";
import { AlertDot } from "@/components/alert-dot";
import { TwoFactorDot } from "@/components/two-factor-dot";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { useT } from "@/components/locale-provider";
import { BrandLogo } from "@/components/brand-mark";
import { ContactAvatar } from "@/components/avatar";
import { MEMBER_PHOTO_EVENT, type MemberPhotoDetail } from "@/lib/member-photo-events";
import {
  isActiveHref,
  navSections,
  NAV_TOP,
  type NavContext,
  type NavItem,
} from "@/components/nav-config";
import { APP_VERSION, BUILD_COMMIT, buildDateLabel, versionLabel } from "@/lib/version";
import { fetchNavCounters, NAV_REFRESH_EVENT } from "@/lib/nav-counters";

/** Botón del pie en menú compacto: cuadro de 32 px centrado, uno por renglón, con fondo al pasar. */
const COMPACT_FOOTER_BTN = "flex h-8 w-8 items-center justify-center rounded-md p-0 hover:bg-accent";

/**
 * Un renglón del menú, como el `side-item` del mockup de la landing: texto
 * semibold, esquinas de 9px y, activo, lavado del acento con tinta azul.
 */
function navItemClass(active: boolean, compact = false) {
  return cn(
    "relative flex items-center gap-[10px] rounded-sm px-2.5 py-2.5 text-[12.5px] font-semibold uppercase tracking-[0.04em] transition-colors lg:py-2",
    compact && "justify-center px-0",
    active
      ? "bg-brand text-brand-fg font-bold shadow-sm before:absolute before:-left-2 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-brand"
      : "text-text-2 hover:bg-accent hover:text-foreground"
  );
}

export function AppNav({
  branding,
  userName,
  userId,
  userPhotoUrl = null,
  role,
  allowedPages,
  theme,
  commit,
  agenda = false,
  pagos = false,
  bulkMessages = false,
  channels = [],
  businessType = null,
  lab = true,
  comments = false,
  support = true,
  adminPanel = false,
  superAdmin = false,
  billingAlert = null,
  billingTrial = false,
  twoFactorMissing = false,
  locked = false,
  open = false,
  onClose,
}: {
  branding: Branding;
  userName: string;
  /** Usuario conectado y su foto de perfil: la tarjeta del pie la muestra (iniciales si no hay). */
  userId?: string;
  userPhotoUrl?: string | null;
  role: string;
  /** Páginas que el rol puede ver (024): el menú solo pinta esas. */
  allowedPages: string[];
  theme: ThemePreference;
  /**
   * Commit resuelto en el servidor. Gana al de build porque puede venir de la
   * plataforma cuando quien construyó no lo pasó como build-arg.
   */
  commit?: string;
  /**
   * 015 — ¿hay agenda en esta instancia? Viene del servidor por prop y no se
   * deduce de los datos: una instancia con la agenda encendida pero sin citas
   * todavía debe ver la entrada igual.
   */
  agenda?: boolean;
  /** ¿Esta instancia tiene Pagos (Stripe) encendidos? Viene del servidor. */
  pagos?: boolean;
  /** ¿Esta instancia tiene Mensajería masiva encendida? Viene del servidor. */
  bulkMessages?: boolean;
  channels?: string[];
  /** Giro del negocio (Negocio → Marca), opcional: de él salen las Utilidades del menú. */
  businessType?: string | null;
  /** ¿Se muestra el Laboratorio? Lo decide el súper-admin por cliente. */
  lab?: boolean;
  /** ¿Se muestra Comentarios? Solo con Facebook o Instagram asignados. */
  comments?: boolean;
  /** ¿Se muestra Soporte? Apagado con PLATFORM_SUPPORT=off (instancia dedicada). */
  support?: boolean;
  adminPanel?: boolean;
  /**
   * Multi-tenant: ¿este usuario administra organizaciones-cliente? Es un
   * atributo de INSTANCIA (lista de correos), no de esta organización — por
   * eso viene del servidor, igual que `agenda`.
   */
  superAdmin?: boolean;
  /** Pago por vencer o vencido; pinta el aviso de «Mi plan». */
  billingAlert?: "soon" | "overdue" | null;
  /** El aviso es de una prueba de autoservicio. */
  billingTrial?: boolean;
  /** Sin verificación en dos pasos: punto rojo en «Cuenta» y «Mi perfil» (sin franja de texto). */
  twoFactorMissing?: boolean;
  /** Sin plan: todo el menú bloqueado salvo «Mi plan». */
  locked?: boolean;
  /** Solo aplica por debajo de `lg`: en escritorio el lateral es fijo. */
  open?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const t = useT();
  // Menú compacto (solo íconos): doble clic en un hueco del menú lo alterna; solo en escritorio.
  const [compactPref, setCompactPref] = useState(false);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    try {
      setCompactPref(localStorage.getItem("nav-compact") === "1");
    } catch {}
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const compact = compactPref && desktop;
  function toggleCompact(e: React.MouseEvent) {
    if (!desktop) return;
    if ((e.target as HTMLElement).closest("a, button, input, select, textarea, label, [role=button], [role=alertdialog]")) return;
    const next = !compactPref;
    setCompactPref(next);
    try {
      localStorage.setItem("nav-compact", next ? "1" : "0");
    } catch {}
  }
  // Foto del usuario conectado: sigue a la del servidor y se actualiza al instante
  // cuando alguien (él mismo o un administrador) la cambia desde Ajustes → Equipo.
  const [myPhoto, setMyPhoto] = useState<string | null>(userPhotoUrl);
  useEffect(() => setMyPhoto(userPhotoUrl), [userPhotoUrl]);
  useEffect(() => {
    const onPhoto = (e: Event) => {
      const d = (e as CustomEvent<MemberPhotoDetail>).detail;
      if (d && d.userId === userId) setMyPhoto(d.photoUrl);
    };
    window.addEventListener(MEMBER_PHOTO_EVENT, onPhoto);
    return () => window.removeEventListener(MEMBER_PHOTO_EVENT, onPhoto);
  }, [userId]);
  const [unread, setUnread] = useState(0);
  const [newComments, setNewComments] = useState(0);
  const [teamUnread, setTeamUnread] = useState(0);
  // Conversaciones en atención humana y menciones sin leer: piden un aviso que parpadea.
  const [handoffs, setHandoffs] = useState(0);
  const [teamMentions, setTeamMentions] = useState(0);
  // «Ayúdame»: consultas abiertas del agente y cuántas llevan más de 15 min.
  const [askOpen, setAskOpen] = useState(0);
  const [askPending, setAskPending] = useState(0);
  // «Atiéndelo»: escalamientos esperando a una persona y cuántos pasan de 10 min.
  const [waiting, setWaiting] = useState(0);
  const [waitingOverdue, setWaitingOverdue] = useState(0);
  /** Tickets abiertos asignados a mí / sin asignar, y mis tareas vencidas (025). */
  const [ticketsMine, setTicketsMine] = useState(0);
  const [ticketsUnassigned, setTicketsUnassigned] = useState(0);
  const [tasksOverdue, setTasksOverdue] = useState(0);
  /** Citas en curso o por resolver (solo llegan si el negocio encendió el LED de citas). */
  const [citasEnCurso, setCitasEnCurso] = useState(0);
  const [citasPorResolver, setCitasPorResolver] = useState(0);
  const [citasLed, setCitasLed] = useState(false);
  /** Respuestas de Soporte sin ver. */
  const [supportUnread, setSupportUnread] = useState(0);

  /**
   * Contadores del menú: UNA petición (`/api/nav/counters`, agregados en el servidor y solo de lo que el
   * rol ve). Los eventos en vivo pueden llegar en ráfaga (varios mensajes, estados…): se juntan en una
   * sola petición (coalescencia) y nunca hay dos en vuelo a la vez.
   */
  const inFlight = useRef(false);
  const queued = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadCounters = useCallback(async () => {
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    try {
      if (locked) {
        // Cuenta bloqueada: solo se cuentan las respuestas de Soporte (lo demás responde 402).
        const res = await fetch("/api/support/unread").catch(() => null);
        if (res?.ok) setSupportUnread(((await res.json()) as { unread?: number }).unread ?? 0);
        return;
      }
      const d = await fetchNavCounters();
      if (!d) return;
      setUnread(d.unread ?? 0);
      setHandoffs(d.handoffs ?? 0);
      setNewComments(d.newComments ?? 0);
      setTeamUnread(d.teamUnread ?? 0);
      setTeamMentions(d.teamMentions ?? 0);
      setAskOpen(d.askOpen ?? 0);
      setAskPending(d.askPending ?? 0);
      setWaiting(d.waiting ?? 0);
      setWaitingOverdue(d.waitingOverdue ?? 0);
      setTicketsMine(d.ticketsMine ?? 0);
      setTicketsUnassigned(d.ticketsUnassigned ?? 0);
      setTasksOverdue(d.tasksOverdue ?? 0);
      setCitasEnCurso(d.citasEnCurso ?? 0);
      setCitasPorResolver(d.citasPorResolver ?? 0);
      setCitasLed((d.citasLed ?? 0) === 1);
      setSupportUnread(d.supportUnread ?? 0);
    } finally {
      inFlight.current = false;
      if (queued.current) {
        queued.current = false;
        void loadCounters();
      }
    }
  }, [locked]);
  /** Pide los contadores en ~400 ms (junta ráfagas de eventos). */
  const refreshCounters = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void loadCounters();
    }, 400);
  }, [loadCounters]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Latido de presencia (026): avisa cada minuto que la app sigue abierta → «en línea» en el chat de equipo.
  useEffect(() => {
    if (locked || !allowedPages.includes("team-chat")) return;
    const beat = () => {
      if (document.visibilityState === "visible") void fetch("/api/team-chat/presence", { method: "POST" }).catch(() => null);
    };
    beat();
    const t = setInterval(beat, 60_000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", beat);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  useEffect(() => {
    // Bloqueada: `loadCounters` solo cuenta Soporte; ahí se reintenta cada minuto por si el aviso en vivo se pierde.
    void loadCounters();
    if (!locked) return;
    const t = setInterval(() => void loadCounters(), 60_000);
    return () => clearInterval(t);
  }, [locked, loadCounters]);

  // El chat avisa al marcar como leído para que el contador baje al instante.
  useEffect(() => {
    if (locked) return;
    window.addEventListener("team-chat:read", refreshCounters);
    return () => window.removeEventListener("team-chat:read", refreshCounters);
  }, [locked, refreshCounters]);

  // La Bandeja marca como leído (o cambia algo) y avisa por aquí; y al volver a la pestaña se relee, porque un aviso en
  // vivo perdido (p. ej. justo al refrescar) dejaba el «(1)» del título pegado.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshCounters();
    };
    window.addEventListener(NAV_REFRESH_EVENT, refreshCounters);
    window.addEventListener("focus", refreshCounters);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(NAV_REFRESH_EVENT, refreshCounters);
      window.removeEventListener("focus", refreshCounters);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshCounters]);

  useEvents({
    onMessageNew: (d) => {
      notifyIncoming(d.message);
      refreshCounters();
    },
    onTicketUpdated: refreshCounters,
    onBookingUpdated: refreshCounters,
    onConversationUpdated: refreshCounters,
    onCommentNew: refreshCounters,
    onTeamMessage: refreshCounters,
    onConsultationUpdated: refreshCounters,
    onSupportMessage: refreshCounters,
    onReconnect: refreshCounters,
  });

  // Solo lo que se puede ver y atender en el menú: Ayúdame y Atiéndelo ya no tienen página (#211), y contarlos dejaba un «(1)» fantasma.
  useTabAlerts(unread + teamUnread + newComments + supportUnread);

  // El LED de citas depende de la hora (una cita empieza o termina sin que llegue ningún evento): con el LED encendido el
  // menú se refresca cada minuto. Con el LED apagado (lo normal) no se pide nada de más.
  useEffect(() => {
    if (!citasLed) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") refreshCounters();
    }, 60_000);
    return () => clearInterval(t);
  }, [citasLed, refreshCounters]);

  const badgeCount = (b: NonNullable<NavItem["badge"]>) =>
    b === "inbox" ? unread : b === "team" ? teamUnread : b === "ayudame" ? askOpen : b === "atiendelo" ? waiting : b === "tickets" ? ticketsMine + ticketsUnassigned : b === "comercial" ? ticketsMine + ticketsUnassigned + tasksOverdue : b === "comunicacion" ? unread + teamUnread + newComments : b === "tasks" ? tasksOverdue : b === "soporte" ? supportUnread : newComments;

  /** ¿Este renglón pide atención ya? Bandeja: atención humana. Chat de equipo: te mencionaron. */
  const alertLabel = (b: NonNullable<NavItem["badge"]>): string | null =>
    (b === "inbox" || b === "comunicacion") && handoffs > 0
      ? `${handoffs} ${handoffs === 1 ? "conversación espera" : "conversaciones esperan"} a una persona`
      : b === "atiendelo" && waitingOverdue > 0
        ? `${waitingOverdue} ${waitingOverdue === 1 ? "chat lleva" : "chats llevan"} más de 10 minutos esperando a una persona`
      : b === "ayudame" && askPending > 0
        ? `${askPending} ${askPending === 1 ? "consulta lleva" : "consultas llevan"} más de 15 minutos sin respuesta`
      : b === "comercial" && citasEnCurso + citasPorResolver > 0
        ? citasAlertText(citasEnCurso, citasPorResolver)
      : (b === "tickets" || b === "comercial") && ticketsUnassigned > 0
        ? `${ticketsUnassigned} ${ticketsUnassigned === 1 ? "ticket abierto sin responsable" : "tickets abiertos sin responsable"}`
      : (b === "tasks" || b === "comercial") && tasksOverdue > 0
        ? `Tienes ${tasksOverdue} ${tasksOverdue === 1 ? "tarea vencida" : "tareas vencidas"}`
      : (b === "team" || b === "comunicacion") && teamMentions > 0
        ? `Te mencionaron en el chat de equipo (${teamMentions})`
        : null;

  const sha = commit || BUILD_COMMIT;

  // Qué ve cada quien: rol y banderas de la instancia (ver `nav-config.ts`).
  const pages = new Set(allowedPages);
  const ctx: NavContext = {
    pages,
    manager: isManager(role),
    superAdmin,
    agenda,
    pagos,
    bulkMessages,
    lab,
    comments,
    support,
    adminPanel,
    channels: new Set(channels),
  };
  const visible = (i: NavItem) => (!i.page || pages.has(i.page) || !!i.anyPage?.some((p) => pages.has(p))) && (!i.when || i.when(ctx));
  const topItems = NAV_TOP.filter(visible);
  // Menú plano: sin encabezados ni desplegables. Se pintan en orden los ítems de cada sección (los que el rol/bandera deja ver);
  // solo uno queda activo a la vez (el de la ruta actual).
  const allItems = navSections(businessType).flatMap((sec) => sec.items.filter(visible));
  // «Mi plan» y «Soporte» van fijos abajo, pegados a la tarjeta de la persona; el resto del menú arriba.
  const PINNED_HREFS = ["/account", "/soporte"];
  const flatItems = allItems.filter((i) => !PINNED_HREFS.includes(i.href));
  const pinnedItems = allItems.filter((i) => PINNED_HREFS.includes(i.href));

  const renderItem = (item: NavItem) => {
    const active = isActiveHref(pathname, item.href);
    if (locked && item.lockable !== false) {
      return (
        <span
          key={item.href}
          aria-disabled="true"
          title={t("Activa un plan para desbloquear")}
          className="flex cursor-not-allowed items-center gap-[10px] rounded-sm px-2.5 py-2.5 text-[12.5px] font-semibold uppercase tracking-[0.04em] text-text-3 opacity-60 lg:py-2"
        >
          <item.icon className="h-[17px] w-[17px] text-text-3" strokeWidth={1.8} />
          <span className="flex-1">{t(item.label)}</span>
          <Lock className="h-3.5 w-3.5" strokeWidth={1.8} />
        </span>
      );
    }
    return (
      // Sin precarga: cada sección precargada corre el layout del servidor (varias consultas), y el menú tiene ~12.
      <Link key={item.href} href={item.href} prefetch={false} aria-current={active ? "page" : undefined} title={compact ? t(item.label) : undefined} aria-label={compact ? t(item.label) : undefined} className={navItemClass(active, compact)}>
        <item.icon
          className={cn("h-[17px] w-[17px]", active ? "text-brand-fg" : "text-text-3")}
          strokeWidth={1.8}
        />
        {!compact && <span className="flex-1">{t(item.label)}</span>}
        {item.soon && !compact && (
          <span className="rounded-full bg-warning-tint px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-warning-text">
            {t("Pronto")}
          </span>
        )}
        {item.badge === undefined && item.href === "/account" && billingAlert && !compact && (
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[10.5px] font-bold",
              billingAlert === "overdue"
                ? "bg-danger-tint text-danger-text"
                : "bg-warning-tint text-warning-text"
            )}
          >
            {billingAlert === "overdue" ? (billingTrial ? "Prueba terminada" : "Vencido") : billingTrial ? "Prueba" : "Por vencer"}
          </span>
        )}
        {item.href === "/profile" && twoFactorMissing && <TwoFactorDot className={compact ? "absolute right-1.5 top-1.5" : "mr-0.5"} />}
        {item.badge && alertLabel(item.badge) && (
          <AlertDot label={alertLabel(item.badge)!} className={compact ? "absolute right-1.5 top-1.5" : "mr-0.5"} />
        )}
        {item.badge && badgeCount(item.badge) > 0 && !compact && (
          <span
            className={cn(
              "flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10.5px] font-bold",
              active ? "bg-brand-fg text-brand" : "bg-brand text-brand-fg"
            )}
          >
            {badgeCount(item.badge)}
          </span>
        )}
      </Link>
    );
  };

  return (
    <aside
      onDoubleClick={toggleCompact}
      // Móvil: cajón que se desliza desde la izquierda (siempre montado, así
      // la transición corre en ambos sentidos). Escritorio: columna fija.
      // `visibility` va en la transición a propósito: al cerrar mantiene el
      // cajón visible mientras se desliza y recién entonces lo oculta, que es
      // lo que lo saca del orden de tabulación en móvil.
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex w-[17rem] shrink-0 flex-col overflow-y-auto border-r bg-subtle px-3 pb-3.5 pt-0 transition-[transform,visibility] duration-200",
        compact ? "lg:w-[4.25rem]" : "lg:w-56",
        "lg:static lg:visible lg:z-auto lg:translate-x-0 lg:overflow-visible lg:rounded-2xl lg:border lg:shadow-sm lg:transition-none",
        open ? "visible translate-x-0 shadow-pop" : "invisible -translate-x-full"
      )}
    >
      {/* Marca: la inicial y el nombre de la marca */}
      <div className={cn("-mx-3 mb-3 flex h-16 items-center gap-1.5 border-b px-5", compact && "justify-center px-0")}>
        {/* En móvil el cajón necesita su propio cierre: el velo no siempre es
            alcanzable con el pulgar. */}
        <button
          onClick={onClose}
          aria-label="Cerrar el menú"
          className="-ml-1 mt-0.5 rounded-md p-1.5 text-text-3 hover:bg-accent hover:text-foreground lg:hidden"
        >
          <X className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </button>
        <div className="min-w-0">
          <BrandLogo branding={branding} className={compact ? "[&>span:last-child]:hidden" : undefined} />
          {!compact && <span className="kicker mt-1 block">Sistema omnicanal</span>}
        </div>
      </div>

      <nav aria-label="Menú principal" className="flex flex-col gap-0.5">
        {topItems.map(renderItem)}
        {flatItems.map(renderItem)}
      </nav>

      <div className="flex-1" />

      {pinnedItems.length > 0 && (
        <nav aria-label="Plan y soporte" className="mb-2 flex flex-col gap-0.5">
          {pinnedItems.map(renderItem)}
        </nav>
      )}

      {/* Compacto: la tarjeta mide lo mismo que un renglón del menú (44 px), así
          que todo va en UNA columna de cuadros de 32 px: avatar, tema, idioma y
          salir. Antes el avatar de 36 px y «ícono + ES» desbordaban la tarjeta. */}
      <div className={cn("mt-1 rounded-2xl border bg-card shadow-sm", compact ? "p-1" : "p-3")}>
        {/* Arriba la persona: el avatar es el logo de la marca, no sus iniciales. */}
        <div className={cn("flex items-center gap-2.5", compact && "justify-center py-0.5")} title={compact ? userName : undefined}>
          <span className="relative shrink-0">
            <ContactAvatar name={userName} seed={userId ?? userName} photoUrl={myPhoto} size={compact ? "sm" : "md"} />
            {/* Foquito verde: la app está abierta, así que estás en línea. */}
            <span
              role="img"
              aria-label={t("En línea")}
              title={t("En línea")}
              className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card bg-success shadow-[0_0_6px_1px] shadow-success/60"
            />
          </span>
          <span className={cn("min-w-0 text-left", compact && "hidden")}>
            <span className="block truncate text-[13px] font-semibold">{userName}</span>
            <span className="block truncate text-[11px] text-text-3">
              {t(ROLE_LABEL[role] ?? "Equipo")} · {t("En línea")}
            </span>
          </span>
        </div>
        {/* Abajo: tema a la izquierda, salir a su derecha (con confirmación). */}
        {confirmSignOut ? (
          <div
            role="alertdialog"
            aria-label={t("¿Cerrar sesión?")}
            className={cn(
              "mt-2 flex items-center gap-1.5 text-[12px]",
              compact && "mt-1 flex-col gap-1 border-t pt-1"
            )}
          >
            {/* Compacto: no cabe la pregunta, así que la lleva el diálogo y los
                dos botones son una palomita y una equis con su título. */}
            <span className={cn("min-w-0 flex-1 truncate text-text-2", compact && "hidden")}>{t("¿Cerrar sesión?")}</span>
            <button
              type="button"
              autoFocus
              aria-label={compact ? t("Sí, salir") : undefined}
              title={compact ? t("Sí, salir") : undefined}
              className={cn(
                "rounded-md bg-brand px-2 py-1 font-medium text-brand-fg",
                compact && COMPACT_FOOTER_BTN
              )}
              onClick={async () => {
                await signOut();
                router.push("/login");
                router.refresh();
              }}
            >
              {compact ? <Check className="h-4 w-4" strokeWidth={2} /> : t("Sí, salir")}
            </button>
            <button
              type="button"
              aria-label={compact ? t("Cancelar") : undefined}
              title={compact ? t("Cancelar") : undefined}
              className={cn(
                "rounded-md px-2 py-1 text-text-2 hover:bg-accent",
                compact && COMPACT_FOOTER_BTN
              )}
              onClick={() => setConfirmSignOut(false)}
            >
              {compact ? <X className="h-4 w-4" strokeWidth={2} /> : t("Cancelar")}
            </button>
          </div>
        ) : (
          <div
            className={cn(
              "mt-2 flex items-center justify-between",
              compact && "mt-1 flex-col gap-0.5 border-t pt-1"
            )}
          >
            <span className={cn("flex items-center gap-1", compact && "flex-col gap-0.5")}>
              <ThemeToggle initial={theme} className={compact ? COMPACT_FOOTER_BTN : undefined} />
              <LanguageToggle compact={compact} className={compact ? COMPACT_FOOTER_BTN : undefined} />
            </span>
            <button
              type="button"
              aria-label={t("Cerrar sesión")}
              title={t("Cerrar sesión")}
              className={cn("rounded p-1 text-text-3 hover:text-foreground", compact && COMPACT_FOOTER_BTN)}
              onClick={() => setConfirmSignOut(true)}
            >
              <LogOut className="h-4 w-4" strokeWidth={1.7} />
            </button>
          </div>
        )}
      </div>

      {/* Qué versión está corriendo. Discreta pero siempre visible: la duda
          "¿ya se desplegó?" aparece justo cuando algo no funciona, y mandar a
          alguien a comparar commits en el servidor significa que no lo hará. */}
      {/* `text-2` y no `text-3`: a 10.5px, el gris más claro no pasa AA contra
          el fondo de la barra. Discreta sí, ilegible no. */}
      {/* El nombre sale de la marca, no de una constante: esto es white-label,
          y una instancia rebautizada que muestre otro nombre en el tooltip delata el
          producto de debajo justo dondel operador la mira todos los días. */}
      <p
        hidden={compact}
        className="mt-2 px-2.5 font-mono text-[10.5px] uppercase tracking-[0.06em] text-text-2"
        title={
          sha
            ? `${branding.name} ${APP_VERSION}, construido del commit ${sha}`
            : `${branding.name} ${APP_VERSION}`
        }
      >
        {versionLabel(sha)}
        {buildDateLabel() && <span className="mt-0.5 block">{buildDateLabel()}</span>}
      </p>
    </aside>
  );
}
