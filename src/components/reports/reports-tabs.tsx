"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/contabilidad/reportes", label: "MÉTRICAS DEL EMBUDO" },
  { href: "/contabilidad/reportes/datos", label: "REPORTES EN PDF" },
] as const;

/** Pestañas de Reportes: métricas de conversión y reportes de datos exportables. */
export function ReportsTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Reportes" className="flex shrink-0 gap-1 border-b px-4 sm:px-6">
      {TABS.map((t) => {
        const active = t.href === "/contabilidad/reportes" ? pathname === "/contabilidad/reportes" : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "border-b-2 px-3 py-2.5 text-[13.5px] font-semibold transition-colors",
              active ? "border-brand text-brand-text" : "border-transparent text-text-2 hover:text-foreground"
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
