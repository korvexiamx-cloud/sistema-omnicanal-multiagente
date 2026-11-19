import { SectionTabsShell } from "@/components/section-tabs-shell";
import { resolveSessionResult } from "@/lib/auth/session";
import { mensajeriaMasivaEnabled } from "@/server/bulk-messages/flag";
import { publicacionesEnabledFor } from "@/server/publications/flag";
import { getOrgEnabledChannels } from "@/server/channels/enabled";

// Las banderas y los canales se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const result = await resolveSessionResult({ allowLocked: true });
  const channels = result.kind === "ok" ? await getOrgEnabledChannels(result.session.organizationId) : new Set<string>();
  const tabs = [
    { href: "/comunicacion/bandeja", label: "BANDEJA", page: "inbox", badge: "inbox" as const },
    { href: "/comunicacion/chat-de-equipo", label: "CHAT INTERNO", page: "team-chat", badge: "team" as const },
    // Facebook/Instagram: solo si el negocio tiene alguno de los dos canales.
    ...(channels.has("messenger") || channels.has("instagram")
      ? [{ href: "/comunicacion/comentarios", label: "COMENTARIOS", page: "comments", badge: "comments" as const }]
      : []),
    { href: "/comunicacion/publicaciones", label: "PUBLICACIONES", page: "inbox", soon: !publicacionesEnabledFor(result.kind === "ok" ? result.session.organizationId : null) },
    ...(mensajeriaMasivaEnabled() ? [{ href: "/comunicacion/mensajeria-masiva", label: "ENVÍOS MASIVOS", page: "bulk-messages" }] : []),
  ];
  return (
    <SectionTabsShell label="Mensajes" tabs={tabs} bare>
      {children}
    </SectionTabsShell>
  );
}
