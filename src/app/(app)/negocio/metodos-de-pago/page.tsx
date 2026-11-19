import { PaymentsClient } from "@/components/settings/payments-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function PaymentsSettingsPage() {
  await requirePage("settings-payments");
  return <PaymentsClient />;
}
