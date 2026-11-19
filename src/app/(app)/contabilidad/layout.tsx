import { SectionTabsShell } from "@/components/section-tabs-shell";
import { pagosEnabled } from "@/server/payments/flag";

// Las banderas se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const tabs = [
    { href: "/contabilidad/recibos", label: "RECIBOS", page: "invoicing" },
    // Solo si esta instancia encendió Stripe (bandera PAGOS).
    ...(pagosEnabled() ? [{ href: "/contabilidad/pagos", label: "PAGOS", page: "payments" }] : []),
    { href: "/contabilidad/reportes", label: "REPORTES", page: "reports" },
  ];
  return (
    <SectionTabsShell label="Contabilidad" tabs={tabs} bare>
      {children}
    </SectionTabsShell>
  );
}
