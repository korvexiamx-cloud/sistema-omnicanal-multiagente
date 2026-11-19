import { notFound } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { WebchatClient } from "@/components/settings/webchat-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export default async function WebchatSettingsPage() {
  await requirePage("settings-channels");
  const session = await getSessionOrNull();
  if (!session || !(await isChannelEnabledForOrg(session.organizationId, "webchat"))) {
    notFound();
  }
  return <WebchatClient />;
}
