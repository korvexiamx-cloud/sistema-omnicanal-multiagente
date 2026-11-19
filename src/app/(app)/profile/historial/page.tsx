import { MemberHistoryPanel } from "@/components/team/member-history-panel";
import { getSessionOrNull } from "@/lib/auth/session";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function ProfileHistoryPage() {
  await requirePage("profile");
  const session = await getSessionOrNull();
  if (!session) return null;
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:px-6 sm:py-4">
        <MemberHistoryPanel userId={session.userId} />
      </div>
    </div>
  );
}
