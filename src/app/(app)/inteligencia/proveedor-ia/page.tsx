import { redirect } from "next/navigation";
import { getOperator } from "@/lib/operator";
import { getSessionOrNull } from "@/lib/auth/session";
import { isAiSettingsEnabled } from "@/server/org-features";
import { AiUsageCard } from "@/components/settings/ai-usage-card";
import { requirePage } from "@/server/roles/guard";
import { VoiceNotesCard } from "@/components/settings/voice-notes-card";
import { ConnectedBanner } from "@/components/settings/connected-banner";
import { loadAudioSettings } from "@/server/ai/audio-settings";

export const dynamic = "force-dynamic";

export default async function AiSettingsPage() {
  await requirePage("settings-ai");
  const session = await getSessionOrNull();
  if (session && !(await isAiSettingsEnabled(session.organizationId))) redirect("/inteligencia/agente");
  // El estado del audio va arriba de todo: lo ve de entrada, antes del consumo.
  const audioConnected = session ? (await loadAudioSettings(session.organizationId)).keyConfigured : false;
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
      <div className="space-y-6">
        {audioConnected && <ConnectedBanner title="Audio conectado" detail={`API de ${getOperator().name}`} />}
        <AiUsageCard />
        <VoiceNotesCard />
      </div>
      </div>
    </div>
  );
}
