import { redirect } from "next/navigation";

// El Agente vive ahora como pestaña de Inteligencia.
export default function LegacyAgentPage() {
  redirect("/inteligencia/agente");
}
