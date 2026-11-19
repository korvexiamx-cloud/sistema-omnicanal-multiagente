import { redirect } from "next/navigation";

// El Laboratorio vive ahora como pestaña de Inteligencia.
export default function LegacyLabPage() {
  redirect("/inteligencia/laboratorio");
}
