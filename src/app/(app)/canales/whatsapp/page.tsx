import { redirect } from "next/navigation";
import { WhatsappWizard } from "@/components/settings/whatsapp-wizard";
import { requirePage } from "@/server/roles/guard";
import { getSessionOrNull } from "@/lib/auth/session";
import { isWhatsappEnabled } from "@/server/org-features";

export const dynamic = "force-dynamic";

export default async function WhatsappSettingsPage() {
  await requirePage("settings-channels");
  const session = await getSessionOrNull();
  if (session && !(await isWhatsappEnabled(session.organizationId))) redirect("/canales/telegram");
  // Pegar WABA ID y token a mano (reconectar / actualizar el número) vive en Administración → App de Meta
  // (súper-admin). Un cliente conecta SIEMPRE con Meta, en modo coexistencia.
  return <WhatsappWizard />;
}
