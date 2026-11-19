import { SectionTabsShell } from "@/components/section-tabs-shell";
import { resolveSessionResult } from "@/lib/auth/session";
import { isAiSettingsEnabled, isLabEnabled } from "@/server/org-features";

// Las banderas y los canales se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const result = await resolveSessionResult({ allowLocked: true });
  // El súper-admin decide por cliente si se muestra el Laboratorio.
  const lab = result.kind === "ok" ? await isLabEnabled(result.session.organizationId) : false;
  const ai = result.kind === "ok" ? await isAiSettingsEnabled(result.session.organizationId) : true;
  const tabs = [
    { href: "/inteligencia/agente", label: "AGENTE", page: "agent" },
    { href: "/inteligencia/automatizaciones", label: "AUTOMATIZACIONES", page: "settings-automations" },
    ...(ai ? [{ href: "/inteligencia/proveedor-ia", label: "VOZ", page: "settings-ai" }] : []),
    { href: "/inteligencia/documentos", label: "DOCUMENTOS", page: "agent" },
    { href: "/inteligencia/imagenes", label: "IMÁGENES Y VIDEOS", page: "agent" },
    ...(lab ? [{ href: "/inteligencia/laboratorio", label: "PRUEBAS", page: "lab" }] : []),
  ];
  return (
    <SectionTabsShell label="Agente de IA" tabs={tabs} bare>
      {children}
    </SectionTabsShell>
  );
}
