import { SectionTabsShell } from "@/components/section-tabs-shell";
import { agendaEnabled } from "@/server/agenda/flag";
import { catalogEnabled } from "@/server/catalog/flag";
import { pagosEnabled } from "@/server/payments/flag";

// Las banderas y los canales se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const tabs = [
    // Productos y servicios: solo si esta instancia encendió el catálogo.
    ...(catalogEnabled() ? [{ href: "/negocio/catalogo", label: "CATÁLOGO", page: "catalog" }] : []),
    // 015: solo si esta instancia encendió la agenda.
    ...(agendaEnabled() ? [{ href: "/negocio/agenda", label: "AGENDA", page: "settings-agenda" }] : []),
    { href: "/negocio/plantillas", label: "PLANTILLAS", page: "settings-templates" },
    // Conexión con Stripe; solo con la bandera PAGOS.
    ...(pagosEnabled() ? [{ href: "/negocio/metodos-de-pago", label: "MÉTODOS DE PAGO", page: "settings-payments" }] : []),
    { href: "/negocio/marca", label: "MARCA", page: "settings-company" },
  ];
  return (
    <SectionTabsShell label="Negocio" tabs={tabs}>
      {children}
    </SectionTabsShell>
  );
}
