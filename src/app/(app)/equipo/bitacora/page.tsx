import { AuditLogClient } from "@/components/settings/audit-log-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function AuditLogSettingsPage() {
  await requirePage("settings-audit");
  return <AuditLogClient />;
}
