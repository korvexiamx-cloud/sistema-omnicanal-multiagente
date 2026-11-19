import { notFound } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { InstagramClient } from "@/components/settings/instagram-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export default async function InstagramSettingsPage() {
  await requirePage("settings-channels");
  // Sin el canal encendido para esta organización, la pantalla no existe —
  // ni por la nav ni tecleando la URL a mano (ADR-001 + Ajustes → Clientes).
  const session = await getSessionOrNull();
  if (!session || !(await isChannelEnabledForOrg(session.organizationId, "instagram"))) {
    notFound();
  }
  return <InstagramClient />;
}
