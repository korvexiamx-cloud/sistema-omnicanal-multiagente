"use client";

import { AlertDot } from "@/components/alert-dot";
import { citasAlertText } from "@/lib/booking-now";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useCanSee } from "@/components/permissions-provider";
import { cn } from "@/lib/utils";
import { fetchNavCounters } from "@/lib/nav-counters";

/** Barra de pestañas de toda ventana (Mensajes, Seguimiento, Ajustes…) y del Dashboard: una sola fuente para que se vean igual. */
/**
 * `overflow-x-auto` + pestañas que no se encogen: en un teléfono (390 px) la barra mide más que la pantalla; sin esto el
 * contenedor la recortaba y «Comentarios», «Publicaciones» o «Envíos masivos» quedaban inalcanzables. Ahora se desliza.
 */
export const TAB_BAR_CLASS =
  "flex h-16 shrink-0 items-stretch gap-1 overflow-x-auto border-b bg-subtle px-3 sm:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/** Una pestaña: mayúsculas, subrayado de la activa. */
export function tabClassName(active: boolean): string {
  return cn(
    "flex shrink-0 items-center whitespace-nowrap rounded-t-md border-b-2 px-4 py-2 text-[15px] font-semibold uppercase transition-colors",
    active ? "border-brand text-brand-text" : "border-transparent text-text-2 hover:text-foreground"
  );
}

type SectionTab = { href: string; label: string; page: string; soon?: boolean; /** Activa solo en esa ruta exacta (un «Resumen» que es la raíz de las demás pestañas). */ exact?: boolean; badge?: "tickets" | "tasks" | "inbox" | "team" | "comments" | "citas" };

function Tab({ href, label, page, soon, badge, count, citasLabel, active }: SectionTab & { active: boolean; count: number; citasLabel: string }) {
  const can = useCanSee(page);
  if (!can) return null;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={tabClassName(active)}
    >
      {label}
      {badge === "citas" && count > 0 && <AlertDot label={citasLabel} className="ml-2" />}
      {badge !== "citas" && count > 0 && (
        <span className="ml-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-brand-fg">{count}</span>
      )}
      {soon && <span className="ml-1.5 text-xs font-medium normal-case tracking-normal text-text-3">Pronto</span>}
    </Link>
  );
}

/** Contadores de las pestañas con aviso (bandeja, chat, comentarios, tickets y tareas): los mismos del menú, vía /api/nav/counters. */
function useTabCounters(enabled: boolean, pathname: string) {
  const [c, setC] = useState({ tickets: 0, tasks: 0, inbox: 0, team: 0, comments: 0, citas: 0, citasLabel: "" });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = async () => {
      // El menú ya los refresca con cada evento en vivo y deja su último dato compartido: al cambiar de pestaña se reutiliza el de hace menos de 15 s (antes se pedían de nuevo en cada pestaña).
      const d = await fetchNavCounters(15_000);
      if (!d || !alive) return;
      setC({
        tickets: (d.ticketsMine ?? 0) + (d.ticketsUnassigned ?? 0),
        tasks: d.tasksOverdue ?? 0,
        inbox: d.unread ?? 0,
        team: d.teamUnread ?? 0,
        comments: d.newComments ?? 0,
        // Citas: solo hay número si el negocio encendió el LED; se muestra como punto rojo que parpadea.
        citas: (d.citasEnCurso ?? 0) + (d.citasPorResolver ?? 0),
        citasLabel: citasAlertText(d.citasEnCurso ?? 0, d.citasPorResolver ?? 0),
      });
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [enabled, pathname]);
  return c;
}

/**
 * Una sección del menú (Administración, Negocio…) como pestañas con el estilo de
 * Reportes. Cada pestaña solo aparece si el rol ve esa página; las que dependen
 * de una bandera las filtra el servidor antes de pasarlas.
 */
export function SectionTabsShell({
  label,
  tabs,
  bare = false,
  children,
}: {
  label: string;
  tabs: SectionTab[];
  /** La página gestiona su propio scroll y margen (Agente, Laboratorio). */
  bare?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const counts = useTabCounters(tabs.some((t) => t.badge), pathname);
  return (
    <div className="flex h-full flex-col">
      <nav aria-label={label} className={TAB_BAR_CLASS}>
        {tabs.map((t) => (
          <Tab key={t.href} {...t} count={t.badge ? counts[t.badge] : 0} citasLabel={counts.citasLabel} active={pathname === t.href || (!t.exact && pathname.startsWith(`${t.href}/`))} />
        ))}
      </nav>
      {bare ? (
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <div className="p-4 sm:p-6">{children}</div>
        </div>
      )}
    </div>
  );
}
