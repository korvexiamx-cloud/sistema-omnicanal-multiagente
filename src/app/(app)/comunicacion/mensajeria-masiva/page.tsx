import { notFound, redirect } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { BulkMessagesClient } from "@/components/bulk-messages/bulk-messages-client";
import { mensajeriaMasivaEnabled } from "@/server/bulk-messages/flag";
import { resolveSessionResult } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function BulkMessagesPage() {
  await requirePage("bulk-messages");
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!mensajeriaMasivaEnabled()) notFound();
  const result = await resolveSessionResult();
  if (result.kind !== "ok") redirect("/login");

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <BulkMessagesClient />
      </div>
    </div>
  );
}
