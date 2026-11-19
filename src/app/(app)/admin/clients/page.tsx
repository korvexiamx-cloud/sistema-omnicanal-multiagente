import { redirect } from "next/navigation";
import { getOperator } from "@/lib/operator";

export const dynamic = "force-dynamic";

/** La administración de clientes vive ahora en el panel aparte (admin.example.com). */
export default function AdminClientsPage() {
  redirect(`${getOperator().panelUrl}/clients`);
}
