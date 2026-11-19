import { SectionTabsShell } from "@/components/section-tabs-shell";
import { resolveSessionResult } from "@/lib/auth/session";
import { isWhatsappEnabled } from "@/server/org-features";
import { getOrgEnabledChannels } from "@/server/channels/enabled";

// Las banderas y los canales se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const result = await resolveSessionResult({ allowLocked: true });
  const channels = result.kind === "ok" ? await getOrgEnabledChannels(result.session.organizationId) : new Set<string>();
  const whatsapp = result.kind === "ok" ? await isWhatsappEnabled(result.session.organizationId) : true;
  const page = "settings-channels";
  const tabs = [
    ...(whatsapp ? [{ href: "/canales/whatsapp", label: "WHATSAPP", page }] : []),
    // Instagram, Messenger, Telegram y Correo solo si el negocio los tiene encendidos.
    ...(channels.has("instagram") ? [{ href: "/canales/instagram", label: "INSTAGRAM", page }] : []),
    ...(channels.has("messenger") ? [{ href: "/canales/messenger", label: "MESSENGER", page }] : []),
    ...(channels.has("telegram") ? [{ href: "/canales/telegram", label: "TELEGRAM", page }] : []),
    ...(channels.has("email") ? [{ href: "/canales/correo", label: "CORREO", page }] : []),
    ...(channels.has("webchat") ? [{ href: "/canales/chat-web", label: "CHAT WEB", page }] : []),
  ];
  return (
    <SectionTabsShell label="Canales" tabs={tabs}>
      {children}
    </SectionTabsShell>
  );
}
