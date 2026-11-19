import { notFound } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { BookingsClient } from "@/components/bookings/bookings-client";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

export default async function BookingsPage() {
  await requirePage("bookings");
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!agendaEnabled()) notFound();
  return (
    <div className="mx-auto flex h-full w-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <BookingsClient />
      </div>
    </div>
  );
}
