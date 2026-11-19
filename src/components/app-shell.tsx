"use client";

import { isLockedAllowedPath } from "@/lib/locked-paths";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import type { Branding } from "@/lib/branding";
import type { ThemePreference } from "@/lib/theme";
import { AppNav } from "@/components/app-nav";
import { PermissionsProvider } from "@/components/permissions-provider";
import { BrandLogo } from "@/components/brand-mark";
import { BillingBanner } from "@/components/billing-banner";

/**
 * Cascarón de la app en dos modos:
 *
 * - Escritorio (lg+): el panel lateral es una columna fija, como siempre.
 * - Móvil/tableta: el lateral sale de la izquierda como cajón sobre un velo,
 *   y arriba queda una barra con el hamburguesa y la marca. El cajón se cierra
 *   solo al navegar (el `pathname` cambia) y con Escape.
 *
 * La altura usa `100dvh` (no `100vh`) porque en el navegador móvil la barra de
 * direcciones se encoge al hacer scroll: con `vh` el compositor de la Bandeja
 * queda debajo del borde visible.
 *
 * El contenedor recorta con `overflow-clip`, no `overflow-hidden`: este último
 * sigue siendo desplazable por código (foco, scrollIntoView, arrastres), y al
 * moverse deja una franja en blanco debajo del panel. `clip` no se puede
 * desplazar de ninguna forma.
 *
 * Y es `relative` para que recorte también a los hijos con `position: absolute` sin
 * ancestro posicionado (p. ej. los `<input class="sr-only">` de los selectores de
 * archivo): sin eso se colocan fuera del panel, alargan el documento y la página
 * entera se desplaza dejando la franja blanca.
 */
export function AppShell({
  branding,
  userName,
  userId,
  userPhotoUrl = null,
  role,
  allowedPages,
  capabilities,
  theme,
  commit,
  agenda = false,
  pagos = false,
  bulkMessages = false,
  lab = true,
  comments = false,
  support = true,
  adminPanel = false,
  channels = [],
  businessType = null,
  superAdmin = false,
  billingAlert = null,
  billingTrial = false,
  locked = false,
  billingDays = null,
  twoFactorMissing = false,
  children,
}: {
  branding: Branding;
  userName: string;
  /** Usuario conectado y su foto de perfil (null = iniciales). */
  userId?: string;
  userPhotoUrl?: string | null;
  role: string;
  /** Páginas que el rol puede ver (024): el menú solo pinta esas. */
  allowedPages: string[];
  /** Acciones que el rol puede hacer (024), para deshabilitar lo que el servidor rechazaría. */
  capabilities: string[];
  theme: ThemePreference;
  /** Commit resuelto en el servidor (build-arg o variable de la plataforma). */
  commit?: string;
  /** 015 — ¿esta instancia tiene agenda? Lo decide el servidor. */
  agenda?: boolean;
  /** ¿Esta instancia tiene Pagos (Stripe)? Lo decide el servidor. */
  pagos?: boolean;
  /** ¿Esta instancia tiene Mensajería masiva? Lo decide el servidor (bandera `MENSAJERIA_MASIVA`). */
  bulkMessages?: boolean;
  /** ¿Este negocio tiene el Laboratorio? Lo decide el súper-admin por cliente. */
  lab?: boolean;
  /** ¿Se muestra Comentarios? Solo con Facebook o Instagram asignados. */
  comments?: boolean;
  support?: boolean;
  /** Panel de administración integrado (`/admin/*`): solo para el súper-admin y con la capa de plataforma encendida. */
  adminPanel?: boolean;
  /** Canales encendidos para este negocio (ítems de «Canales»). */
  channels?: string[];
  /** Giro del negocio: de él salen las Utilidades del menú. */
  businessType?: string | null;
  /** Multi-tenant: ¿el usuario actual administra organizaciones-cliente? */
  superAdmin?: boolean;
  /** Aviso de cobro para el menú del cliente: pago por vencer o vencido. */
  billingAlert?: "soon" | "overdue" | null;
  /** El aviso de «Mi plan» es de una prueba (dice «Prueba» en lugar de «Por vencer»). */
  billingTrial?: boolean;
  /** Sin plan: el menú bloquea todo salvo «Mi plan». */
  locked?: boolean;
  /** Días para el próximo pago (negativo = vencido); para el texto del banner. */
  billingDays?: number | null;
  /** La persona conectada no tiene la verificación en dos pasos activa: punto rojo en el menú. */
  twoFactorMissing?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);

  // Navegar = cerrar el cajón. Sin esto, tocar "Pipeline" deja el velo encima
  // de la pantalla recién cargada.
  const router = useRouter();
  // Respaldo en el cliente: sin plan, solo «Mi plan» y «Soporte»; cualquier otra ruta regresa a /account.
  useEffect(() => {
    if (locked && !isLockedAllowedPath(pathname)) router.replace("/account");
  }, [locked, pathname, router]);

  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  return (
    <PermissionsProvider capabilities={capabilities} pages={allowedPages}>
    <div className="relative flex h-dvh overflow-clip bg-background lg:gap-2 lg:bg-[linear-gradient(135deg,var(--accent-tint),var(--bg-panel))] lg:p-2">
      {navOpen && (
        <button
          aria-label="Cerrar el menú"
          tabIndex={-1}
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 z-40 bg-overlay lg:hidden"
        />
      )}

      <AppNav
        branding={branding}
        commit={commit}
        userName={userName}
        userId={userId}
        userPhotoUrl={userPhotoUrl}
        role={role}
        allowedPages={allowedPages}
        theme={theme}
        agenda={agenda}
        pagos={pagos}
        bulkMessages={bulkMessages}
        lab={lab}
        comments={comments}
        support={support}
        adminPanel={adminPanel}
        channels={channels}
        businessType={businessType}
        superAdmin={superAdmin}
        billingAlert={billingAlert}
        billingTrial={billingTrial}
        twoFactorMissing={twoFactorMissing}
        locked={locked}
        open={navOpen}
        onClose={() => setNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col bg-background lg:overflow-clip lg:rounded-2xl lg:border lg:shadow-sm">
        <header className="flex h-12 shrink-0 items-center gap-1.5 border-b bg-subtle px-2 lg:hidden">
          <button
            onClick={() => setNavOpen(true)}
            aria-label="Abrir el menú"
            aria-expanded={navOpen}
            className="rounded-md p-2 text-text-2 hover:bg-accent hover:text-foreground"
          >
            <Menu className="h-5 w-5" strokeWidth={1.8} />
          </button>
          <BrandLogo branding={branding} className="min-w-0" />
        </header>

        {/* «Por vencer» solo se avisa con la insignia de «Mi plan» en el menú; el banner queda para el pago ya vencido. */}
        {billingAlert === "overdue" && <BillingBanner alert={billingAlert} days={billingDays} />}

        <main className="min-h-0 min-w-0 flex-1 overflow-clip">{children}</main>
      </div>
    </div>
    </PermissionsProvider>
  );
}
