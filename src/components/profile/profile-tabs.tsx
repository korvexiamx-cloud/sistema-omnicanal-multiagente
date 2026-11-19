"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { AlertDot } from "@/components/alert-dot";

const TABS = [
  { href: "/profile", label: "PERFIL", needsAgenda: false },
  { href: "/profile/agenda", label: "AGENDA Y HORARIO", needsAgenda: true },
  { href: "/profile/historial", label: "HISTORIAL", needsAgenda: false },
  { href: "/profile/seguridad", label: "SEGURIDAD", needsAgenda: false },
] as const;

/** Pestañas de Mi perfil, con el mismo estilo que las de Reportes. */
export function ProfileTabs({ agenda, twoFactorMissing = false }: { agenda: boolean; twoFactorMissing?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Mi perfil" className="flex h-16 shrink-0 items-stretch gap-1 overflow-x-auto border-b bg-subtle px-3 sm:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {TABS.filter((t) => agenda || !t.needsAgenda).map((t) => {
        const active = t.href === "/profile" ? pathname === "/profile" : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-t-md border-b-2 px-4 py-2 text-[15px] font-semibold uppercase transition-colors",
              active ? "border-brand text-brand-text" : "border-transparent text-text-2 hover:text-foreground"
            )}
          >
            {t.label}
            {t.href === "/profile/seguridad" && twoFactorMissing && (
              <AlertDot label="Activa la verificación en dos pasos" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
