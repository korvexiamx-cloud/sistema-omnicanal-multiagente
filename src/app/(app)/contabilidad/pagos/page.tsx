import { notFound, redirect } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { PaymentsClient } from "@/components/payments/payments-client";
import { pagosEnabled } from "@/server/payments/flag";
import { resolveSessionResult } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  await requirePage("payments");
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!pagosEnabled()) notFound();
  const result = await resolveSessionResult();
  if (result.kind !== "ok") redirect("/login");

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <PaymentsClient />
      </div>
    </div>
  );
}
