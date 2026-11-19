import { SectionTabsShell } from "@/components/section-tabs-shell";
import { agendaEnabled } from "@/server/agenda/flag";

// Las banderas se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const tabs = [
    { href: "/comercial/contactos", label: "CONTACTOS", page: "contacts" },
    { href: "/comercial/pipeline", label: "PIPELINE", page: "pipeline" },
    // 015: solo si esta instancia encendió la agenda.
    ...(agendaEnabled() ? [{ href: "/comercial/citas", label: "CITAS", page: "bookings", badge: "citas" as const }] : []),
    { href: "/comercial/tareas", label: "TAREAS", page: "tasks", badge: "tasks" as const },
    { href: "/comercial/tickets", label: "TICKETS", page: "tickets", badge: "tickets" as const },
    { href: "/comercial/informes", label: "INFORMES", page: "informes" },
    { href: "/comercial/lealtad", label: "LEALTAD", page: "loyalty" },
    { href: "/comercial/etiquetas", label: "ETIQUETAS", page: "tags" },
  ];
  return (
    <SectionTabsShell label="Clientes" tabs={tabs} bare>
      {children}
    </SectionTabsShell>
  );
}
