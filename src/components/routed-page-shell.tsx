"use client";

import { usePathname } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { navTitleForPath } from "@/components/nav-config";

/**
 * Marco de las páginas movidas desde Ajustes: el título sale del menú lateral
 * (`nav-config.ts`, una sola fuente) según la ruta, así que cada página muestra
 * el suyo sin repetirlo y sin que un layout compartido se quede con el anterior.
 */
export function RoutedPageShell({
  children,
  tabbed = [],
}: {
  children: React.ReactNode;
  /** Rutas que llevan la barra de pestañas (una sola, activa) en vez del encabezado con título. */
  tabbed?: string[];
}) {
  const pathname = usePathname();
  const title = navTitleForPath(pathname) ?? "";
  if (!tabbed.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return <PageShell title={title}>{children}</PageShell>;
  }
  return (
    <div className="flex h-full flex-col">
      <nav aria-label={title} className="flex h-16 shrink-0 items-stretch gap-1 overflow-x-auto border-b bg-subtle px-3 sm:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <span
          aria-current="page"
          className="flex items-center rounded-t-md border-b-2 border-brand px-4 py-2 text-[15px] font-semibold uppercase text-brand-text"
        >
          {title}
        </span>
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
