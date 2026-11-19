import { getSessionOrNull } from "@/lib/auth/session";
import { requirePage } from "@/server/roles/guard";
import { TeamChatClient } from "@/components/team-chat/team-chat-client";

export const dynamic = "force-dynamic";

/** Chat interno de los equipos de Ajustes → Equipo (todos los roles; cada quien ve solo los suyos). */
export default async function TeamChatPage() {
  await requirePage("team-chat");
  const session = await getSessionOrNull();
  return (
    <div className="h-full">
      <TeamChatClient userId={session?.userId ?? ""} />
    </div>
  );
}
