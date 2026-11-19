import { ReportsClient } from "@/components/reports/reports-client";
import { requirePage } from "@/server/roles/guard";


export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  await requirePage("reports");
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <ReportsClient />
      </div>
    </div>
  );
}
