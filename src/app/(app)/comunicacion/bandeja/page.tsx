import { InboxClient } from "@/components/inbox/inbox-client";
import { requirePage } from "@/server/roles/guard";
import { CHANNEL_ORDER } from "@/lib/channels";
import { getSessionOrNull } from "@/lib/auth/session";
import { enabledChannels, getOrgEnabledChannels } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  await requirePage("inbox");
  /**
   * 014 — Qué bandejas existen se decide en el servidor, no mirando los datos.
   * Si se dedujera de las conversaciones cargadas, la marca de canal aparecería
   * y desaparecería sola: una instancia con Instagram encendido pero sin DMs
   * todavía se vería como una instancia de un solo canal, y el primer mensaje
   * repintaría la lista entera.
   *
   * Son los canales de ESTE negocio (los que el súper-admin le asignó), no los
   * de toda la instancia: un cliente que solo tiene WhatsApp no ve los otros
   * tres contadores.
   */
  const session = await getSessionOrNull();
  const enabled = session
    ? await getOrgEnabledChannels(session.organizationId)
    : enabledChannels();
  const channels = CHANNEL_ORDER.filter((c) => enabled.has(c));

  return <InboxClient channels={channels} />;
}
