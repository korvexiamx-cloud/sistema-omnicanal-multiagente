import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { getAuthSession, getServiceStatusCached, resolveSessionResult } from "@/lib/auth/session";
import { isSuperAdminEmail } from "@/lib/superadmin";
import { normalizeThemePreference, THEME_COOKIE, THEME_COOKIE_LEGACY } from "@/lib/theme";
import { getBranding } from "@/server/branding";
import { AppShell } from "@/components/app-shell";
import { SuspendedScreen } from "@/components/suspended-screen";
import { isLockedAllowedPath } from "@/lib/locked-paths";
import { resolveBuildCommit } from "@/lib/version";
import { agendaEnabled } from "@/server/agenda/flag";
import { pagosEnabled } from "@/server/payments/flag";
import { mensajeriaMasivaEnabled } from "@/server/bulk-messages/flag";
import { isLabEnabled } from "@/server/org-features";
import { getOrgEnabledChannels } from "@/server/channels/enabled";
import { getOrganizationBillingStatus } from "@/server/admin/clients";
import { isManager } from "@/lib/roles";
import { getAccess } from "@/server/roles/service";
import { getMemberPhoto } from "@/server/team/photos";
import { getBusinessType } from "@/server/business-type";
import { getPlatform } from "@/lib/platform-mode";
import { isUserFlaggedSuperAdmin } from "@/server/auth/on-signup";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const result = await resolveSessionResult({ allowLocked: true });
  if (result.kind === "unauthenticated" || result.kind === "locked") redirect("/login");
  if (result.kind === "suspended") {
    return <SuspendedScreen reason={result.reason} />;
  }
  const session = result.session;
  // La sesión de Better Auth y el estado del servicio ya vienen resueltos (una vez por petición).
  const authSession = await getAuthSession();
  const isSuperAdmin = isSuperAdminEmail(authSession?.user.email);
  // Todo lo demás es independiente: en paralelo, no en cadena (antes ~8 esperas seguidas).
  const [service, access, branding, lab, channels, billing, userPhoto, businessType] = await Promise.all([
    // Sin plan: solo «Mi plan» (y la API lo exige también). El agente
    // queda en pausa; al pagar todo se desbloquea solo.
    isSuperAdmin ? Promise.resolve(null) : getServiceStatusCached(session.organizationId),
    getAccess(session),
    getBranding(session.organizationId),
    isLabEnabled(session.organizationId),
    // Canales de este negocio: alimentan Comentarios y los ítems de la sección Canales (una sola consulta).
    getOrgEnabledChannels(session.organizationId),
    // Aviso del "Mi plan" en el menú: solo lo ve quien administra un negocio cliente.
    !isSuperAdmin && isManager(session.role)
      ? getOrganizationBillingStatus(session.organizationId).catch(() => null)
      : Promise.resolve(null),
    // Solo la foto de ESTA persona (antes: la de todo el equipo, data-URLs incluidas, en cada página).
    getMemberPhoto(session.organizationId, session.userId),
    // Giro del negocio: decide las Utilidades del menú.
    getBusinessType(session.organizationId).catch(() => null),
  ]);
  const locked = service?.planLocked ?? false;
  // Un agente (rol member) no ve «Mi plan»: se queda en la pantalla de aviso.
  if (locked && !isManager(session.role)) {
    return <SuspendedScreen reason="El servicio de tu organización está en pausa por falta de plan o de pago. Pide al propietario que lo regularice en «Mi plan»." />;
  }
  if (locked) {
    const path = (await headers()).get("x-pathname") ?? "";
    // Sin ruta (middleware no corrió) no se redirige: evita un bucle a sí mismo.
    if (path && !isLockedAllowedPath(path)) redirect("/account");
  }
  let billingAlert: "soon" | "overdue" | null = null;
  let billingDays: number | null = null;
  const billingTrial = billing?.isTrial === true;
  if (billing?.daysLeft != null) {
    billingAlert = billing.daysLeft < 0 ? "overdue" : billing.daysLeft <= 3 || billingTrial ? "soon" : null;
    billingDays = billing.daysLeft;
  }
  const theme = normalizeThemePreference(
    ((await cookies()).get(THEME_COOKIE) ?? (await cookies()).get(THEME_COOKIE_LEGACY))?.value
  );

  return (
    <AppShell
      branding={branding}
      userName={authSession?.user.name ?? "Usuario"}
      userId={session.userId}
      // Foto del usuario conectado (su perfil de miembro): la tarjeta del menú la muestra en vez del logo.
      userPhotoUrl={userPhoto}
      role={session.role}
      allowedPages={[...access.pages]}
      capabilities={[...access.capabilities]}
      theme={theme}
      // Se resuelve aquí, en el servidor: el cliente no ve `SOURCE_COMMIT`.
      commit={resolveBuildCommit()}
      // Qué módulos opcionales existen se decide en el servidor y baja por
      // prop, igual que los canales de la Bandeja. El nav es un componente de
      // cliente: no puede —ni debe— leer variables de entorno.
      agenda={agendaEnabled()}
      pagos={pagosEnabled()}
      bulkMessages={mensajeriaMasivaEnabled()}
      // El súper-admin enciende el Laboratorio por cliente.
      lab={lab}
      // Comentarios de Facebook e Instagram: solo si el negocio tiene alguno de los dos.
      comments={channels.has("messenger") || channels.has("instagram")}
      support={getPlatform().support}
      adminPanel={getPlatform().adminApi && (isSuperAdmin || (await isUserFlaggedSuperAdmin(session.userId)))}
      channels={[...channels]}
      businessType={businessType}
      // Súper-admin de INSTANCIA (crea organizaciones-cliente), no un rol de
      // esta organización — de ahí que se calcule por correo, no por `role`.
      superAdmin={isSuperAdmin}
      billingAlert={billingAlert}
      billingTrial={billingTrial}
      locked={locked}
      billingDays={billingDays}
      twoFactorMissing={!(authSession?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled}
    >
      {children}
    </AppShell>
  );
}
