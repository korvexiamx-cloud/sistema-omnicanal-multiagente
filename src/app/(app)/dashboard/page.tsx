import { requirePage } from "@/server/roles/guard";
import { DashboardClient } from "@/components/dashboard/dashboard-client";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await requirePage("dashboard");
  return (
    <div className="h-full">
      <DashboardClient />
    </div>
  );
}
