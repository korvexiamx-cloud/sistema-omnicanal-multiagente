import { BrandingClient } from "@/components/settings/branding-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function BrandingSettingsPage() {
  await requirePage("settings-company");
  return (
    <div className="space-y-6">
      <BrandingClient />
    </div>
  );
}
