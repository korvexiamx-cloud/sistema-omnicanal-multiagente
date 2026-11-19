import { createHash } from "node:crypto";
import { getEnv } from "@/lib/env";
import { gcalRedirectUri } from "@/server/agenda/gcal/config";
import type { GcalLink } from "@/server/agenda/gcal/links";

/**
 * REST directo de Google Calendar (sin SDK: la constitución no admite
 * dependencias nuevas para esto). Todo lanza `GcalError`; `authBroken` marca
 * que hay que pedir a la persona que reconecte (permiso revocado o caducado).
 */

export class GcalError extends Error {
  readonly status: number | null;
  readonly authBroken: boolean;
  constructor(message: string, opts?: { status?: number | null; authBroken?: boolean }) {
    super(message);
    this.name = "GcalError";
    this.status = opts?.status ?? null;
    this.authBroken = opts?.authBroken ?? false;
  }
}

type LinkAuth = Pick<GcalLink, "id" | "refreshToken" | "calendarId">;

type Cached = { token: string; expiresAtMs: number };
const g = globalThis as unknown as { __gcalTokens?: Map<string, Cached> };
const cache = () => (g.__gcalTokens ??= new Map());

function tokenKey(link: Pick<GcalLink, "id" | "refreshToken">): string {
  return createHash("sha256").update(`${link.id}:${link.refreshToken}`).digest("hex");
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const env = getEnv();
  let res: Response;
  try {
    res = await fetch(`${env.GOOGLE_OAUTH_BASE_URL}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GOOGLE_OAUTH_CLIENT_ID ?? "",
        client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET ?? "",
        ...params,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new GcalError(`No se pudo contactar a Google: ${err}`);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    // 400 invalid_grant / 401: el permiso se revocó o caducó → reconectar.
    throw new GcalError(`Google rechazó el permiso: ${detail}`, {
      status: res.status,
      authBroken: res.status === 400 || res.status === 401,
    });
  }
  return (await res.json().catch(() => ({}))) as TokenResponse;
}

/** Cambia el `code` del consentimiento por el refresh token. */
export async function exchangeCode(code: string): Promise<{ refreshToken: string }> {
  const r = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: gcalRedirectUri() });
  if (!r.refresh_token) {
    throw new GcalError("Google no entregó permiso de acceso continuo; vuelve a intentar la conexión");
  }
  return { refreshToken: r.refresh_token };
}

async function accessToken(link: Pick<GcalLink, "id" | "refreshToken">): Promise<string> {
  const key = tokenKey(link);
  const hit = cache().get(key);
  if (hit && hit.expiresAtMs > Date.now()) return hit.token;
  const r = await tokenRequest({ refresh_token: link.refreshToken, grant_type: "refresh_token" });
  if (!r.access_token) throw new GcalError("Google no devolvió un token de acceso");
  cache().set(key, {
    token: r.access_token,
    expiresAtMs: Date.now() + Math.max(30, (r.expires_in ?? 3600) - 60) * 1000,
  });
  return r.access_token;
}

export function clearTokenCache(): void {
  cache().clear();
}

async function api(link: LinkAuth, suffix: string, init: RequestInit & { allow404?: boolean } = {}): Promise<unknown> {
  const token = await accessToken(link);
  const url = `${getEnv().GOOGLE_CAL_BASE_URL}/calendars/${encodeURIComponent(link.calendarId)}/events${suffix}`;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new GcalError(`No se pudo contactar a Google: ${err}`);
  }
  if ((res.status === 404 || res.status === 410) && init.allow404) return null;
  if (res.status === 204) return null;
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new GcalError(`Google respondió ${res.status}: ${detail}`, {
      status: res.status,
      authBroken: res.status === 401,
    });
  }
  return await res.json().catch(() => null);
}

export type GEvent = {
  id: string;
  status?: string;
  transparency?: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
  /** Enlace de Google Meet del evento, cuando la conferencia ya existe. */
  hangoutLink?: string;
  /** Invitados del evento (el cliente, cuando se le manda la invitación). */
  attendees?: { email?: string; responseStatus?: string }[];
  conferenceData?: {
    entryPoints?: { entryPointType?: string; uri?: string }[];
    createRequest?: { status?: { statusCode?: string } };
  };
};

/** El enlace de la videollamada de un evento, o null si aún no existe (Google la crea en segundo plano). */
export function meetUrlOf(ev: Pick<GEvent, "hangoutLink" | "conferenceData"> | null | undefined): string | null {
  if (!ev) return null;
  if (ev.hangoutLink) return ev.hangoutLink;
  const video = ev.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video" && e.uri);
  return video?.uri ?? null;
}

function meetCreateRequest(requestId: string) {
  return {
    createRequest: {
      // `requestId` hace idempotente el reintento: el mismo id no crea una segunda conferencia.
      requestId,
      conferenceSolutionKey: { type: "hangoutsMeet" },
    },
  };
}

/** Prueba la conexión y devuelve el nombre del calendario (en el primario, el correo). */
export async function probeCalendar(link: LinkAuth): Promise<string | null> {
  const r = (await api(link, "?maxResults=1")) as { summary?: string } | null;
  return r?.summary ?? null;
}

/** Eventos del rango, ya expandidos (los recurrentes salen como ocurrencias sueltas). */
export async function listEvents(link: LinkAuth, range: { fromIso: string; toIso: string }): Promise<GEvent[]> {
  const out: GEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 8; page++) {
    const q = new URLSearchParams({
      timeMin: range.fromIso,
      timeMax: range.toIso,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
      showDeleted: "false",
    });
    if (pageToken) q.set("pageToken", pageToken);
    const r = (await api(link, `?${q.toString()}`)) as { items?: GEvent[]; nextPageToken?: string } | null;
    out.push(...(r?.items ?? []));
    pageToken = r?.nextPageToken;
    if (!pageToken) return out;
  }
  // Quedaron páginas sin leer: devolver lo leído haría pasar una lectura truncada por completa y el importador
  // borraría bloqueos que sí existen. Se falla cerrado y esa sincronización simplemente no corre.
  throw new GcalError("El calendario tiene demasiados eventos en el rango: la lectura quedó incompleta");
}

type EventBody = {
  summary: string;
  description?: string;
  startUtc: string;
  durationMinutes: number;
  timezone: string;
  /** Marca para reconocer en la importación los eventos que el propio CRM creó. */
  bookingId: string;
};

function endOf(startUtc: string, durationMinutes: number): string {
  return new Date(Date.parse(startUtc) + durationMinutes * 60_000).toISOString();
}

export async function insertEvent(link: LinkAuth, b: EventBody): Promise<string> {
  return (await insertEventWithMeet(link, b, false)).id;
}

/**
 * Crea el evento; con `meet` le pide a Google una conferencia de Meet. La respuesta puede traer el
 * enlace de inmediato o `pending` (entonces `meetUrl` es null y se relee con `getEvent`).
 */
export async function insertEventWithMeet(
  link: LinkAuth,
  b: EventBody,
  meet: boolean,
  /** Correo del cliente: queda como invitado y Google le manda la invitación (y sus actualizaciones). */
  attendeeEmail?: string | null
): Promise<{ id: string; meetUrl: string | null }> {
  const body = {
    summary: b.summary,
    description: b.description,
    start: { dateTime: b.startUtc, timeZone: b.timezone },
    end: { dateTime: endOf(b.startUtc, b.durationMinutes), timeZone: b.timezone },
    extendedProperties: { private: { crmBooking: b.bookingId } },
    ...(meet ? { conferenceData: meetCreateRequest(b.bookingId) } : {}),
    ...(attendeeEmail ? { attendees: [{ email: attendeeEmail }] } : {}),
  };
  const r = (await api(link, eventQuery({ meet, notify: Boolean(attendeeEmail) }), {
    method: "POST",
    body: JSON.stringify(body),
  })) as GEvent | null;
  if (!r?.id) throw new GcalError("Google no devolvió el id del evento");
  return { id: r.id, meetUrl: meet ? meetUrlOf(r) : null };
}

/** Parámetros de consulta de un evento: Meet (`conferenceDataVersion`) y aviso a los invitados (`sendUpdates=all`). */
export function eventQuery(opts: { meet?: boolean; notify?: boolean }): string {
  const q = new URLSearchParams();
  if (opts.meet) q.set("conferenceDataVersion", "1");
  if (opts.notify) q.set("sendUpdates", "all");
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Un evento por id; null si ya no existe. */
export async function getEvent(link: LinkAuth, eventId: string): Promise<GEvent | null> {
  return (await api(link, `/${encodeURIComponent(eventId)}`, { allow404: true })) as GEvent | null;
}

/**
 * Le agrega Meet a un evento que ya existe (reintento de "enlace pendiente"). No duplica: si el evento ya
 * tiene conferencia devuelve esa; el `requestId` fijo cubre un doble clic.
 */
export async function addMeetToEvent(
  link: LinkAuth,
  eventId: string,
  requestId: string
): Promise<string | null> {
  const current = await getEvent(link, eventId);
  if (!current) return null;
  const existing = meetUrlOf(current);
  if (existing) return existing;
  const r = (await api(link, `/${encodeURIComponent(eventId)}?conferenceDataVersion=1`, {
    method: "PATCH",
    allow404: true,
    body: JSON.stringify({ conferenceData: meetCreateRequest(requestId) }),
  })) as GEvent | null;
  return meetUrlOf(r);
}

export async function patchEvent(
  link: LinkAuth,
  eventId: string,
  b: Pick<EventBody, "startUtc" | "durationMinutes" | "timezone">,
  /** `true`: Google avisa a los invitados del cambio (la cita se movió). */
  notify = false
): Promise<void> {
  await api(link, `/${encodeURIComponent(eventId)}${eventQuery({ notify })}`, {
    method: "PATCH",
    allow404: true,
    body: JSON.stringify({
      start: { dateTime: b.startUtc, timeZone: b.timezone },
      end: { dateTime: endOf(b.startUtc, b.durationMinutes), timeZone: b.timezone },
    }),
  });
}

/** Idempotente: un 404/410 es éxito (ya no estaba). `notify`: Google avisa a los invitados de la cancelación. */
export async function deleteEvent(link: LinkAuth, eventId: string, notify = false): Promise<void> {
  await api(link, `/${encodeURIComponent(eventId)}${eventQuery({ notify })}`, { method: "DELETE", allow404: true });
}

/**
 * Agrega al cliente como invitado de un evento que YA existe (el correo llegó después de agendar). Conserva los
 * invitados que hubiera; si ya está, no hace nada. `true` si el evento existe y el cliente quedó invitado.
 */
export async function addAttendee(link: LinkAuth, eventId: string, email: string): Promise<boolean> {
  const current = await getEvent(link, eventId);
  if (!current) return false;
  const attendees = current.attendees ?? [];
  if (attendees.some((a) => a.email?.toLowerCase() === email.toLowerCase())) return true;
  await api(link, `/${encodeURIComponent(eventId)}${eventQuery({ notify: true })}`, {
    method: "PATCH",
    allow404: true,
    body: JSON.stringify({ attendees: [...attendees.map((a) => ({ email: a.email })), { email }] }),
  });
  return true;
}
