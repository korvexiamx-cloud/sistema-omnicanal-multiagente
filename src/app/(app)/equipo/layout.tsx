import { SectionTabsShell } from "@/components/section-tabs-shell";

// Las banderas y los canales se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

const TABS = [
  { href: "/equipo/miembros", label: "MIEMBROS", page: "settings-team" },
  { href: "/equipo/roles", label: "ROLES", page: "settings-roles" },
  { href: "/equipo/bitacora", label: "HISTORIAL", page: "settings-audit" },
];

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <SectionTabsShell label="Usuarios" tabs={TABS}>
      {children}
    </SectionTabsShell>
  );
}
