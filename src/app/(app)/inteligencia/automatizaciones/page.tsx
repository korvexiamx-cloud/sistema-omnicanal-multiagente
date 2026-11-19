import { AutomationsClient } from "@/components/settings/automations-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function AutomationsSettingsPage() {
  await requirePage("settings-automations");
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <AutomationsClient />
    </div>
  );
}
