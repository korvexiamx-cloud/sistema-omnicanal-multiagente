import { TeamClient } from "@/components/settings/team-client";
import { requirePage } from "@/server/roles/guard";
import { AgendaResourcesClient } from "@/components/settings/agenda-resources-client";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

export default async function TeamSettingsPage() {
  await requirePage("settings-team");
  return (
    <TeamClient
      catalogSlot={agendaEnabled() ? <AgendaResourcesClient section="catalog" /> : null}
    />
  );
}
