import { InformesClient } from "@/components/informes/informes-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function InformesPage() {
  await requirePage("informes");
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <InformesClient />
      </div>
    </div>
  );
}
