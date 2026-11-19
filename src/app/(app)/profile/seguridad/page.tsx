import { SecurityClient } from "@/components/settings/security-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function ProfileSecurityPage() {
  await requirePage("settings-security");
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <SecurityClient />
      </div>
    </div>
  );
}
