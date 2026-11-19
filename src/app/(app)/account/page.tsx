import { redirect } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { AccountStatusClient } from "@/components/account/account-status-client";
import { resolveSessionResult } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  await requirePage("account");
  const result = await resolveSessionResult({ allowLocked: true });
  if (result.kind !== "ok") redirect("/login");

  return (
    <div className="mx-auto flex h-full w-full flex-col">
      <header className="border-b px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="text-[17px] font-bold tracking-tight">Mi plan</h2>
        <p className="text-xs text-muted-foreground">
          Tu plan, tus pagos y lo que incluye tu servicio.
        </p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <AccountStatusClient />
      </div>
    </div>
  );
}
