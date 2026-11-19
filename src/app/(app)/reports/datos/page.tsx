import { redirect } from "next/navigation";

// Esta pantalla vive ahora como pestaña de Contabilidad.
export default function LegacyRedirect() {
  redirect("/contabilidad/reportes/datos");
}
