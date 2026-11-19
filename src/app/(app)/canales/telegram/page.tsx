import { notFound } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { TelegramClient } from "@/components/settings/telegram-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export default async function TelegramSettingsPage() {
  await requirePage("settings-channels");
  const session = await getSessionOrNull();
  if (!session || !(await isChannelEnabledForOrg(session.organizationId, "telegram"))) {
    notFound();
  }
  return <TelegramClient />;
}
