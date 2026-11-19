import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { gcalAuthUrl } from "@/server/agenda/gcal/config";

/**
 * Estado anti-CSRF del consentimiento de Google. Viaja en una cookie httpOnly
 * de vida corta: el `nonce` se compara con el `state` que Google devuelve y el
 * resto dice A QUIÉN se conecta (persona o ubicación) y a dónde volver. Los
 * permisos se vuelven a comprobar en el callback, así que manipular la cookie
 * no da acceso a nada.
 */

const STATE_COOKIE = "gcal_oauth_state";

type ConnectTarget = { kind: "pro" | "loc"; id: string; back: string };

/** Solo rutas internas: nada de redirigir a otro dominio. */
export function safeBack(raw: unknown): string {
  return typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
}

export async function beginConnect(target: ConnectTarget): Promise<string> {
  const nonce = randomBytes(16).toString("hex");
  (await cookies()).set(STATE_COOKIE, encodeURIComponent(JSON.stringify({ nonce, ...target })), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/oauth/google-calendar",
    maxAge: 600,
  });
  return gcalAuthUrl(nonce);
}

export async function readState(stateParam: string | null): Promise<(ConnectTarget & { nonce: string }) | null> {
  const jar = await cookies();
  const raw = jar.get(STATE_COOKIE)?.value;
  jar.delete(STATE_COOKIE);
  if (!raw || !stateParam) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as ConnectTarget & { nonce: string };
    if (parsed.nonce !== stateParam) return null;
    if ((parsed.kind !== "pro" && parsed.kind !== "loc") || typeof parsed.id !== "string") return null;
    return { ...parsed, back: safeBack(parsed.back) };
  } catch {
    return null;
  }
}
