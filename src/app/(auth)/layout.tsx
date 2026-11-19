import { cookies } from "next/headers";
import { getOperator } from "@/lib/operator";
import { normalizeThemePreference, THEME_COOKIE, THEME_COOKIE_LEGACY } from "@/lib/theme";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { ChannelRow } from "@/components/auth/channel-row";
import { LegalLinks } from "@/components/auth/legal-links";
import { AuthBackdrop } from "@/components/auth/auth-backdrop";
import { SeasonAccessory } from "@/components/auth/season-accessory";
import { SeasonProvider } from "@/components/auth/season-provider";
import { seasonForDate } from "@/lib/seasons";

/**
 * Pantalla de entrada: rejilla difuminada y dos resplandores del acento
 * detrás del formulario, con el nombre de la marca. El acento es siempre el
 * cian de example.com (clase `.auth-shell`, ver globals.css) pero el
 * claro/oscuro sigue la preferencia del usuario, como el resto del CRM.
 *
 * El fondo y un detalle del logo cambian solos por temporada (Halloween,
 * Navidad…): ver `lib/seasons.ts`. El logo, el formulario y el texto no cambian.
 *
 * Sin sesión no hay organización de la que sacar marca (así no se filtra la
 * de un cliente a esta pantalla, compartida por toda la instancia) — así que
 * aquí se usa siempre la identidad fija de la plataforma, la misma que la
 * pestaña del navegador (`/api/branding/favicon` sin sesión).
 */
export default async function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const theme = normalizeThemePreference(
    ((await cookies()).get(THEME_COOKIE) ?? (await cookies()).get(THEME_COOKIE_LEGACY))?.value,
  );
  const season = seasonForDate();
  const PLATFORM_NAME = getOperator().platformName;
  return (
    <SeasonProvider initial={season.id}>
      <main className="auth-shell relative flex min-h-dvh items-center justify-center overflow-hidden bg-subtle p-4">
        <AuthBackdrop />
        <ThemeToggle
          initial={theme}
          iconShows="next"
          className="absolute right-3.5 top-3.5 z-10 grid h-[34px] w-[34px] place-items-center rounded-[10px] border border-border-strong bg-card p-0 text-text-2 hover:bg-accent hover:text-foreground"
        />

        <LanguageToggle className="absolute right-14 top-3.5 z-10 h-[34px] rounded-[10px] border border-border-strong bg-card px-2 text-text-2 hover:bg-accent hover:text-foreground" />

        <div className="relative w-full max-w-[400px]">
          <div className="mb-9 flex flex-col items-center gap-5 text-center">
            {/*
            Dos PNG del arte original (fuente: LOGO/ de Mario) — uno con el
            wordmark en tinta marino para fondo claro, otro en blanco para
            fondo oscuro; el icono con degradado es igual en ambos. El toggle
            es CSS puro (`.auth-logo-*` en globals.css), sin JS y sin
            parpadeo al cargar.
          */}
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- marca fija de la plataforma, bundleada */}
              <img
                src="/brand/brand-logo-light.png"
                alt={PLATFORM_NAME}
                className="auth-logo-light h-[76px] w-auto object-contain drop-shadow-sm"
              />
              {/* eslint-disable-next-line @next/next/no-img-element -- marca fija de la plataforma, bundleada */}
              <img
                src="/brand/brand-logo-dark.png"
                alt={PLATFORM_NAME}
                className="auth-logo-dark h-[76px] w-auto object-contain drop-shadow-sm"
              />
              <SeasonAccessory />
            </div>
            <div className="space-y-2.5">
              <h1 className="sr-only">{PLATFORM_NAME}</h1>
              <p className="auth-tagline text-[16px] font-semibold uppercase tracking-tight">
                EL SISTEMA OMNICANAL QUE GESTIONA TU EMPRESA
              </p>
              <ChannelRow />
            </div>
          </div>
          {children}
          <LegalLinks />
        </div>
      </main>
    </SeasonProvider>
  );
}
