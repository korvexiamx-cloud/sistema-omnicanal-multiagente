import { TicketsClient } from "@/components/tickets/tickets-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
  await requirePage("tickets");
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <TicketsClient />
      </div>
    </div>
  );
}
