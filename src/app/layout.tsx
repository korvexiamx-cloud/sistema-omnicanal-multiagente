import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, normalizeLocale } from "@/lib/i18n";
import { DomTranslator } from "@/components/dom-translator";
import { ConfirmHost } from "@/components/ui/confirm-dialog";
import { LocaleProvider } from "@/components/locale-provider";
import localFont from "next/font/local";
import { accentCssVariables, DEFAULT_BRANDING } from "@/lib/branding";
import { getOperator, toPublicOperator } from "@/lib/operator";
import { OperatorProvider } from "@/components/operator-provider";
import { normalizeThemePreference, THEME_COOKIE, THEME_COOKIE_LEGACY } from "@/lib/theme";
import { getSessionOrNull } from "@/lib/auth/session";
import { getBranding } from "@/server/branding";
import "./globals.css";

/**
 * Marca para <head> (título, `<link rel="icon">`, acento): la del negocio
 * DENTRO de su panel ya autenticado (scoped por `session.organizationId`,
 * como en el resto de la app), o la de la plataforma sin sesión — nunca la de
 * "la organización que sea", que es justo lo que filtraba marca entre
 * clientes al login o a la pestaña de otro negocio.
 */
async function getHeadBranding() {
  const session = await getSessionOrNull().catch(() => null);
  return getBranding(session?.organizationId).catch(() => DEFAULT_BRANDING);
}

// Las cuatro voces de la marca, ALOJADAS en el repo (src/fonts, solo el
// subconjunto latino, woff2). Antes las bajaba Google en cada build en cada
// build y, si Google fallaba, se caía el deploy. Licencia: SIL OFL 1.1 (ver
// src/fonts/README.md), que permite el alojamiento propio. Sin CDN: soberanía.
const archivo = localFont({
  src: [{ path: "../fonts/archivo-normal-100-900.woff2", weight: "100 900", style: "normal" }],
  variable: "--font-sans",
  display: "swap",
  fallback: ["Arial"],
  adjustFontFallback: "Arial",
});
const instrumentSerif = localFont({
  src: [
    { path: "../fonts/instrument-serif-normal-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/instrument-serif-italic-400.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-serif",
  display: "swap",
  fallback: ["Times New Roman"],
  adjustFontFallback: "Times New Roman",
});
const plexMono = localFont({
  src: [
    { path: "../fonts/plex-mono-normal-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/plex-mono-normal-500.woff2", weight: "500", style: "normal" },
    { path: "../fonts/plex-mono-normal-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
  fallback: ["Courier New"],
  adjustFontFallback: false,
});
// Cuarta voz: la de los titulares de example.com (hero en negrita
// geométrica). Solo se usa en las pantallas de auth, sin sesión.
const syne = localFont({
  src: [{ path: "../fonts/syne-normal-700-800.woff2", weight: "700 800", style: "normal" }],
  variable: "--font-display",
  display: "swap",
  fallback: ["Arial"],
  adjustFontFallback: "Arial",
});

export const dynamic = "force-dynamic";

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export async function generateMetadata(): Promise<Metadata> {
  return {
    // Fijos: la pestaña del navegador es del producto del operador (`lib/operator.ts`) en TODA
    // sesión — con o sin login, y sin importar qué organización esté
    // logueada. Un cliente personaliza el logo del menú lateral
    // (`Ajustes → Marca`), nunca esto.
    title: getOperator().platformName,
    description: "CRM omnicanal con agente de IA y Laboratorio de auto-evaluación",
    icons: { icon: "/api/branding/favicon" },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const branding = await getHeadBranding();
  const jar = await cookies();
  const theme = normalizeThemePreference((jar.get(THEME_COOKIE) ?? jar.get(THEME_COOKIE_LEGACY))?.value);
  const locale = normalizeLocale(jar.get(LOCALE_COOKIE)?.value);
  return (
    <html
      lang={locale}
      className={`${archivo.variable} ${instrumentSerif.variable} ${plexMono.variable} ${syne.variable}`}
      // La preferencia siempre es explícita: el tema viaja resuelto en el HTML
      // del servidor, así que no hay divergencia con el cliente ni parpadeo.
      data-theme={theme}
    >
      <head>
        {/* Acento white-label inyectado en SSR: sin flash de tema */}
        <style
          dangerouslySetInnerHTML={{ __html: accentCssVariables(branding.accent) }}
        />
      </head>
      <body className="font-sans">
        <OperatorProvider operator={toPublicOperator(getOperator())}>
          <LocaleProvider locale={locale}>{children}</LocaleProvider>
        </OperatorProvider>
        <ConfirmHost />
        <DomTranslator locale={locale} />
      </body>
    </html>
  );
}
