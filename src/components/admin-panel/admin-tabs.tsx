"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TAB_BAR_CLASS, tabClassName } from "@/components/section-tabs-shell";

/** Pestañas del panel de administración (solo súper-admin). Una pestaña queda activa en su ruta y en las de adentro. */
const TABS = [
  { href: "/admin/clients", label: "Clientes" },
  { href: "/admin/signups", label: "Solicitudes" },
  { href: "/admin/accounting", label: "Contabilidad" },
  { href: "/admin/ai-usage", label: "API de IA" },
  { href: "/admin/payment-format", label: "Formato de pago" },
  { href: "/admin/support", label: "Chat de clientes" },
  { href: "/admin/meta", label: "App de Meta" },
];

export function AdminTabs() {
  const path = usePathname() ?? "";
  return (
    <nav aria-label="Administración" className={TAB_BAR_CLASS}>
      {TABS.map((t) => {
        const active = path === t.href || path.startsWith(`${t.href}/`);
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={tabClassName(active)}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
