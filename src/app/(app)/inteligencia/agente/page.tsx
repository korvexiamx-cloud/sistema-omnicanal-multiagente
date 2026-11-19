import { AgentWorkspace } from "@/components/agent/agent-workspace";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function AgentPage() {
  await requirePage("agent");
  return <AgentWorkspace />;
}
