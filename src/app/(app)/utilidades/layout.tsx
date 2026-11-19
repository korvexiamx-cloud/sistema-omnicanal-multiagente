import { SectionTabsShell } from "@/components/section-tabs-shell";
import { getSessionOrNull } from "@/lib/auth/session";
import { businessTypeById } from "@/lib/business-types";
import { getBusinessType } from "@/server/business-type";

// El giro se lee en cada petición: cambiarlo en Negocio → Marca cambia las pestañas.
export const dynamic = "force-dynamic";

/**
 * Utilidades del giro como PESTAÑAS (mismo formato que Negocio, Agente, Equipo…): primero un «Resumen» con todas las
 * herramientas y luego una pestaña por herramienta. Sin giro (o un giro sin utilidades) no hay pestañas y la página
 * explica dónde elegirlo.
 */
export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await getSessionOrNull();
  const type = session ? businessTypeById(await getBusinessType(session.organizationId)) : null;
  const tools = (type?.utilities ?? []).map((u) => ({
    href: `/utilidades/${u.id}`,
    label: u.name.toUpperCase(),
    page: "informes",
  }));
  if (tools.length === 0) return <div className="h-full">{children}</div>;
  const tabs = [{ href: "/utilidades", label: "RESUMEN", page: "informes", exact: true }, ...tools];
  return (
    <SectionTabsShell label="Utilidades" tabs={tabs}>
      {children}
    </SectionTabsShell>
  );
}
