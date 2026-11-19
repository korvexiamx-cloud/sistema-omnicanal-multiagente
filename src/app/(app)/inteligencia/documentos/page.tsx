import { DocUnderstandingPanel } from "@/components/agent/doc-understanding-panel";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

/** Lectura de archivos del cliente (PDF, CSV, Excel, Word): sin IA, para todos los negocios. */
export default async function Page() {
  await requirePage("agent");
  return <DocUnderstandingPanel mode="documentos" />;
}
