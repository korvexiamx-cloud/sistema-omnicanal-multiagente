import { redirect } from "next/navigation";

// La seguridad vive ahora como pestaña de Mi perfil.
export default function SecuritySettingsPage() {
  redirect("/profile/seguridad");
}
