import { redirect } from "next/navigation";
import { requirePanelPage } from "@/server/admin/guard";

export const dynamic = "force-dynamic";

/** La administración de clientes vive aquí mismo: `/admin` abre la lista de clientes. */
export default async function AdminHome() {
  await requirePanelPage();
  redirect("/admin/clients");
}
