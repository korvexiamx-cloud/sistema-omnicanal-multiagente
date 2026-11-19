import { notFound } from "next/navigation";
import { ProfileClient } from "@/components/profile/profile-client";
import { agendaEnabled } from "@/server/agenda/flag";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function ProfileAgendaPage() {
  await requirePage("profile");
  if (!agendaEnabled()) notFound();
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <ProfileClient section="agenda" />
      </div>
    </div>
  );
}
