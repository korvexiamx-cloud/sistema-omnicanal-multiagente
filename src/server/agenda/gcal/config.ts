import { getEnv } from "@/lib/env";

/**
 * Sincronización de Google Calendar por persona y por ubicación (en los dos
 * sentidos). Conector OPCIONAL (Constitución II): sin las credenciales de la
 * app OAuth de la instancia no existe para nadie y la agenda funciona igual,
 * con su disponibilidad 100% local.
 */

const GCAL_SCOPE = "https://www.googleapis.com/auth/calendar.events";

export function gcalConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);
}

export function gcalRedirectUri(): string {
  return `${getEnv().APP_BASE_URL.replace(/\/$/, "")}/api/oauth/google-calendar/callback`;
}

export function gcalAuthUrl(state: string): string {
  const env = getEnv();
  const params = new URLSearchParams({
    client_id: env.GOOGLE_OAUTH_CLIENT_ID ?? "",
    redirect_uri: gcalRedirectUri(),
    response_type: "code",
    scope: GCAL_SCOPE,
    // `offline` + `consent`: sin ambos Google no entrega refresh token en reconexiones.
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${env.GOOGLE_AUTH_URL}?${params.toString()}`;
}
