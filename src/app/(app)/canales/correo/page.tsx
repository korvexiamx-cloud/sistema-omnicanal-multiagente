import { notFound } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { EmailClient } from "@/components/settings/email-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export default async function EmailSettingsPage() {
  await requirePage("settings-channels");
  const session = await getSessionOrNull();
  if (!session || !(await isChannelEnabledForOrg(session.organizationId, "email"))) {
    notFound();
  }
  return <EmailClient />;
}
