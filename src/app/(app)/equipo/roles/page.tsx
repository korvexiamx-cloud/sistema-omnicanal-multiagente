import { RolesClient } from "@/components/settings/roles-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function RolesSettingsPage() {
  await requirePage("settings-roles");
  return <RolesClient />;
}
