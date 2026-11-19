import { getEnv } from "@/lib/env";
import { getMetaConfig } from "@/server/platform/meta-config";

/**
 * 017/014 — OAuth de Meta como Tech Provider.
 *
 * el operador tiene UNA app de Facebook y UNA de Instagram para toda la instancia;
 * cada organización-cliente solo autoriza con un clic ("Continuar con
 * Facebook/Instagram", "Conectar WhatsApp con Meta") en vez de crear su propia
 * app en developers.facebook.com y pegar tokens a mano. Las credenciales
 * resultantes se guardan exactamente igual que las de un negocio que sí trae
 * su propia app (mismo `source: "meta"`, mismas tablas): esta capa solo
 * automatiza cómo se consiguen.
 *
 * Los datos de la app se capturan en /admin/meta (guardados cifrados) o, como
 * respaldo, en variables de entorno (ver `server/platform/meta-config.ts`).
 * Sin ellos, este flujo no existe para nadie: la UI vuelve al pegado manual de
 * token (BYO app), que sigue funcionando igual que antes.
 */

export async function facebookOAuthAvailable(): Promise<boolean> {
  const { facebook } = await getMetaConfig();
  return Boolean(facebook.appId && facebook.appSecret);
}

export async function instagramOAuthAvailable(): Promise<boolean> {
  const { instagram } = await getMetaConfig();
  return Boolean(instagram.appId && instagram.appSecret);
}

export async function whatsappEmbeddedAvailable(): Promise<boolean> {
  const { whatsapp } = await getMetaConfig();
  return Boolean(whatsapp.appId && whatsapp.appSecret && whatsapp.configId);
}

function redirectUri(path: string): string {
  return `${getEnv().APP_BASE_URL.replace(/\/$/, "")}${path}`;
}

/* ---------- Facebook Login for Business (Messenger) ---------- */

export async function facebookAuthUrl(state: string): Promise<string> {
  const env = getEnv();
  const { facebook } = await getMetaConfig();
  const params = new URLSearchParams({
    client_id: facebook.appId!,
    redirect_uri: redirectUri("/api/oauth/facebook/callback"),
    state,
    response_type: "code",
  });
  if (facebook.loginConfigId) {
    params.set("config_id", facebook.loginConfigId);
  }
  return `https://www.facebook.com/${env.META_GRAPH_API_VERSION}/dialog/oauth?${params}`;
}

type FbTokenResponse = { access_token: string; token_type: string; expires_in?: number };

export class MetaOAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MetaOAuthError";
  }
}

async function fbGet<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null;
  if (!res.ok || !json || json.error) {
    throw new MetaOAuthError(json?.error?.message ?? `Meta respondió ${res.status}`);
  }
  return json;
}

export async function exchangeFacebookCode(code: string): Promise<string> {
  const env = getEnv();
  const { facebook } = await getMetaConfig();
  const params = new URLSearchParams({
    client_id: facebook.appId!,
    client_secret: facebook.appSecret!,
    redirect_uri: redirectUri("/api/oauth/facebook/callback"),
    code,
  });
  const json = await fbGet<FbTokenResponse>(
    `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/oauth/access_token?${params}`
  );
  return json.access_token;
}

/** Token de usuario de larga duración (~60 días): las páginas heredan "no expira". */
export async function exchangeLongLivedUserToken(shortToken: string): Promise<string> {
  const env = getEnv();
  const { facebook } = await getMetaConfig();
  const params = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: facebook.appId!,
    client_secret: facebook.appSecret!,
    fb_exchange_token: shortToken,
  });
  const json = await fbGet<FbTokenResponse>(
    `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/oauth/access_token?${params}`
  );
  return json.access_token;
}

export type FacebookPage = { id: string; name: string; access_token: string };

/**
 * Páginas propiedad de un Business Portfolio (Meta Business Suite) no
 * aparecen en /me/accounts aunque la persona tenga acceso total ahí: ese
 * endpoint clásico solo lista páginas con un rol personal "a la antigua".
 * Para las de negocio hay que pedirlas por cada Business que administra el
 * usuario vía /{business_id}/owned_pages, que requiere el permiso
 * business_management (agregado a la Configuration de Facebook Login).
 */
async function listBusinessOwnedPages(userToken: string): Promise<FacebookPage[]> {
  const env = getEnv();
  const base = `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}`;
  let businesses: { id: string }[];
  try {
    const res = await fbGet<{ data: { id: string }[] }>(
      `${base}/me/businesses?${new URLSearchParams({ access_token: userToken })}`
    );
    businesses = res.data;
  } catch {
    return [];
  }

  const pages: FacebookPage[] = [];
  for (const business of businesses) {
    try {
      const res = await fbGet<{ data: FacebookPage[] }>(
        `${base}/${business.id}/owned_pages?${new URLSearchParams({
          fields: "id,name,access_token",
          access_token: userToken,
        })}`
      );
      pages.push(...res.data);
    } catch {
      // Sin business_management aprobado para ese Business en particular: se
      // ignora y se sigue con los demás en vez de tumbar todo el login.
    }
  }
  return pages;
}

export async function listFacebookPages(userToken: string): Promise<FacebookPage[]> {
  const env = getEnv();
  const params = new URLSearchParams({ access_token: userToken });
  const json = await fbGet<{ data: FacebookPage[] }>(
    `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/me/accounts?${params}`
  );
  const businessPages = await listBusinessOwnedPages(userToken);
  const byId = new Map<string, FacebookPage>();
  for (const page of [...json.data, ...businessPages]) byId.set(page.id, page);
  return [...byId.values()];
}

/** Suscribe la página a los campos del webhook: sin esto, Meta no entrega nada. */
export async function subscribePageWebhook(pageId: string, pageToken: string): Promise<void> {
  const env = getEnv();
  const params = new URLSearchParams({
    subscribed_fields: "messages,message_echoes,messaging_postbacks,feed",
    access_token: pageToken,
  });
  const res = await fetch(
    `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/${pageId}/subscribed_apps?${params}`,
    { method: "POST" }
  );
  if (!res.ok) {
    throw new MetaOAuthError("No se pudo suscribir la página al webhook");
  }
}

/* ---------- WhatsApp Embedded Signup ---------- */

/**
 * Cambia el `code` que entrega FB.login (Embedded Signup) por un token de
 * negocio. El SDK de JS no usa redirect_uri: enviarlo haría fallar el canje.
 */
export async function exchangeWhatsappCode(code: string): Promise<string> {
  const env = getEnv();
  const { whatsapp } = await getMetaConfig();
  const params = new URLSearchParams({
    client_id: whatsapp.appId!,
    client_secret: whatsapp.appSecret!,
    code,
  });
  const json = await fbGet<FbTokenResponse>(
    `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/oauth/access_token?${params}`
  );
  return json.access_token;
}

/**
 * Respaldo para cuando Meta completa el login (hay `code`) pero el
 * `postMessage` de Embedded Signup (evento FINISH con waba_id/phone_number_id)
 * nunca llega — típicamente porque el número YA estaba vinculado a esta app en
 * modo coexistencia desde un intento anterior, así que Meta no repite el
 * handshake de "nueva autorización". En ese caso el token que sí obtuvimos
 * tiene acceso al WABA igual: lo encontramos recorriendo los negocios y
 * cuentas de WhatsApp que ese token puede ver.
 */
type DebugTokenResponse = {
  data?: {
    granular_scopes?: { scope: string; target_ids?: string[] }[];
  };
};

export async function discoverWhatsappAccount(
  token: string
): Promise<{ wabaId: string; phoneNumberId: string } | null> {
  const env = getEnv();
  const { whatsapp } = await getMetaConfig();
  const base = `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}`;

  async function phoneNumberFor(wabaId: string): Promise<string | null> {
    try {
      const res = await fbGet<{ data: { id: string }[] }>(
        `${base}/${wabaId}/phone_numbers?${new URLSearchParams({ access_token: token })}`
      );
      return res.data[0]?.id ?? null;
    } catch (err) {
      console.warn(
        `[discoverWhatsappAccount] phone_numbers de ${wabaId} falló:`,
        err instanceof Error ? err.message : err
      );
      return null;
    }
  }

  // Camino oficial: el token que entrega el code exchange de Embedded Signup
  // es de negocio, no de usuario personal — /me/businesses y
  // /me/whatsapp_business_accounts no aplican para él. Lo que SÍ expone qué
  // WABA autorizó la persona son los `granular_scopes` del propio token
  // (scope whatsapp_business_management → target_ids), vía debug_token con el
  // token de la APP (appId|appSecret) como inspector.
  try {
    const appToken = `${whatsapp.appId}|${whatsapp.appSecret}`;
    const debug = await fbGet<DebugTokenResponse>(
      `${base}/debug_token?${new URLSearchParams({ input_token: token, access_token: appToken })}`
    );
    const wabaScope = debug.data?.granular_scopes?.find(
      (s) => s.scope === "whatsapp_business_management"
    );
    for (const wabaId of wabaScope?.target_ids ?? []) {
      const phoneNumberId = await phoneNumberFor(wabaId);
      if (phoneNumberId) return { wabaId, phoneNumberId };
    }
    if (!wabaScope?.target_ids?.length) {
      console.warn(
        "[discoverWhatsappAccount] debug_token sin granular_scopes de whatsapp_business_management:",
        JSON.stringify(debug.data)
      );
    }
  } catch (err) {
    console.warn(
      "[discoverWhatsappAccount] debug_token falló:",
      err instanceof Error ? err.message : err
    );
  }

  // Respaldos: por si el token sí es de usuario (variantes según cómo Meta
  // arma el token de coexistencia).
  try {
    const direct = await fbGet<{ data: { id: string }[] }>(
      `${base}/me/whatsapp_business_accounts?${new URLSearchParams({ access_token: token })}`
    );
    for (const waba of direct.data) {
      const phoneNumberId = await phoneNumberFor(waba.id);
      if (phoneNumberId) return { wabaId: waba.id, phoneNumberId };
    }
  } catch (err) {
    console.warn(
      "[discoverWhatsappAccount] me/whatsapp_business_accounts falló:",
      err instanceof Error ? err.message : err
    );
  }

  let businesses: { id: string }[] = [];
  try {
    const res = await fbGet<{ data: { id: string }[] }>(
      `${base}/me/businesses?${new URLSearchParams({ access_token: token })}`
    );
    businesses = res.data;
  } catch (err) {
    console.warn(
      "[discoverWhatsappAccount] me/businesses falló:",
      err instanceof Error ? err.message : err
    );
  }

  for (const business of businesses) {
    for (const edge of ["client_whatsapp_business_accounts", "owned_whatsapp_business_accounts"]) {
      try {
        const res = await fbGet<{ data: { id: string }[] }>(
          `${base}/${business.id}/${edge}?${new URLSearchParams({
            fields: "id",
            access_token: token,
          })}`
        );
        for (const waba of res.data) {
          const phoneNumberId = await phoneNumberFor(waba.id);
          if (phoneNumberId) return { wabaId: waba.id, phoneNumberId };
        }
      } catch (err) {
        console.warn(
          `[discoverWhatsappAccount] ${business.id}/${edge} falló:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  }
  console.warn("[discoverWhatsappAccount] no se encontró ningún WABA con este token");
  return null;
}

/* ---------- Instagram API with Instagram Login ---------- */

export async function instagramAuthUrl(state: string): Promise<string> {
  const { instagram } = await getMetaConfig();
  const params = new URLSearchParams({
    client_id: instagram.appId!,
    redirect_uri: redirectUri("/api/oauth/instagram/callback"),
    response_type: "code",
    scope: "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments,instagram_business_content_publish",
    state,
  });
  return `https://www.instagram.com/oauth/authorize?${params}`;
}

type IgShortTokenResponse = { access_token: string; user_id: string };
type IgLongTokenResponse = { access_token: string; expires_in: number };

export async function exchangeInstagramCode(code: string): Promise<IgShortTokenResponse> {
  const { instagram } = await getMetaConfig();
  const body = new URLSearchParams({
    client_id: instagram.appId!,
    client_secret: instagram.appSecret!,
    grant_type: "authorization_code",
    redirect_uri: redirectUri("/api/oauth/instagram/callback"),
    code,
  });
  const res = await fetch("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json().catch(() => null)) as
    | (IgShortTokenResponse & { error_message?: string })
    | null;
  if (!res.ok || !json?.access_token) {
    throw new MetaOAuthError(json?.error_message ?? `Instagram respondió ${res.status}`);
  }
  return json;
}

/** Token de larga duración (~60 días, refrescable): el corto dura 1 hora. */
export async function exchangeLongLivedInstagramToken(shortToken: string): Promise<string> {
  const { instagram } = await getMetaConfig();
  const params = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: instagram.appSecret!,
    access_token: shortToken,
  });
  const json = await fbGet<IgLongTokenResponse>(
    `https://graph.instagram.com/access_token?${params}`
  );
  return json.access_token;
}

/**
 * Perfil de la cuenta autorizada. `user_id` es el id de la cuenta profesional
 * (el `1784…`), el MISMO que llega como `entry[].id` en el webhook. El `id` que
 * devuelve el intercambio del código es otro (Instagram-scoped) y no coincide,
 * así que guardarlo hace que Meta entregue los DM pero nadie los reconozca.
 */
export async function fetchInstagramProfile(
  token: string
): Promise<{ username: string | null; accountId: string | null }> {
  const env = getEnv();
  const params = new URLSearchParams({ fields: "user_id,username", access_token: token });
  const json = await fbGet<{ user_id?: string | number; username?: string }>(
    `https://graph.instagram.com/${env.META_GRAPH_API_VERSION}/me?${params}`
  );
  return {
    username: json.username ?? null,
    accountId: json.user_id != null ? String(json.user_id) : null,
  };
}

export async function fetchInstagramUsername(token: string): Promise<string | null> {
  return (await fetchInstagramProfile(token)).username;
}

/**
 * Suscribe la cuenta a los webhooks `messages` y `comments` de la app de
 * Instagram. Sin este paso el login deja el token guardado pero Meta NUNCA
 * entrega ni los DM ni los comentarios (el CRM solo los ve al forzar
 * "Sincronizar Instagram", que lee por API en vez de esperar el webhook) — es
 * el mismo requisito que `subscribePageWebhook` para Messenger y
 * `subscribeAppToWaba` para WhatsApp, solo que la Instagram API with
 * Instagram Login lo expone en `graph.instagram.com` en vez de
 * `graph.facebook.com`. Best-effort: un fallo aquí no debe tumbar la
 * conexión, pero si nunca llegan mensajes o comentarios, empezar por revisar
 * este log.
 */
export async function subscribeInstagramWebhook(
  igUserId: string,
  token: string
): Promise<void> {
  const base = process.env.IG_GRAPH_BASE_URL ?? "https://graph.instagram.com";
  const version = process.env.META_GRAPH_API_VERSION ?? "v25.0";
  const params = new URLSearchParams({
    subscribed_fields: "messages,comments",
    access_token: token,
  });
  const res = await fetch(`${base}/${version}/${igUserId}/subscribed_apps?${params}`, {
    method: "POST",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new MetaOAuthError(`No se pudo suscribir la cuenta de Instagram al webhook: ${text}`);
  }
}
