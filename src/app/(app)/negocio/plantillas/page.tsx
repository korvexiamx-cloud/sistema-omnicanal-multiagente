import { TemplatesClient } from "@/components/settings/templates-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function TemplatesSettingsPage() {
  await requirePage("settings-templates");
  return <TemplatesClient />;
}
