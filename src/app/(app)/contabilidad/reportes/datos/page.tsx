import { DataReportsClient } from "@/components/reports/data-reports-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function DataReportsPage() {
  await requirePage("reports");
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <DataReportsClient />
      </div>
    </div>
  );
}
