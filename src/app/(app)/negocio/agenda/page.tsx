import { notFound } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { AgendaClient } from "@/components/settings/agenda-client";
import { AssignmentClient } from "@/components/settings/assignment-client";
import { PublicBookingCard } from "@/components/settings/public-booking-card";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

export default async function AgendaSettingsPage() {
  await requirePage("settings-agenda");
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!agendaEnabled()) notFound();
  return (
    <AgendaClient>
      <AssignmentClient />
      <PublicBookingCard />
    </AgendaClient>
  );
}
