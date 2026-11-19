import { z } from "zod";
import { apiError } from "@/lib/api";
import { getPlatform, platformOff404 } from "@/lib/platform-mode";
import { clientIp } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { activateSignupRequest, getActivationInfo } from "@/server/signup/service";

export const dynamic = "force-dynamic";

const LIMIT = { windowMs: 15 * 60 * 1000, max: 20 };

/** Consulta si un enlace de activación sigue vigente (para pintar la pantalla de contraseña). */
export async function GET(req: Request) {
  if (!getPlatform().signup) return platformOff404();
  if (!checkRateLimit(`signup-act-get:${clientIp(req.headers, "local")}`, LIMIT).allowed) {
    return apiError(429, "rate_limited", "Demasiados intentos. Espera unos minutos.");
  }
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const info = await getActivationInfo(token);
  if (!info) return apiError(404, "invalid_token", "El enlace no es válido o ya venció.");
  return Response.json({ ok: true, ...info });
}

const bodySchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(128) });

/** Activa la cuenta con la contraseña elegida: aquí SÍ se crean el usuario, la organización y la prueba de 7 días. */
export async function POST(req: Request) {
  if (!getPlatform().signup) return platformOff404();
  if (!checkRateLimit(`signup-act-post:${clientIp(req.headers, "local")}`, LIMIT).allowed) {
    return apiError(429, "rate_limited", "Demasiados intentos. Espera unos minutos.");
  }
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return apiError(422, "invalid_body", "El cuerpo debe ser JSON válido");
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return apiError(422, "invalid_body", "Datos inválidos");
  const res = await activateSignupRequest(parsed.data.token, parsed.data.password);
  if (!res.ok) {
    const status = res.code === "weak_password" ? 422 : res.code === "failed" ? 500 : 400;
    return apiError(status, res.code, res.message);
  }
  return Response.json({ ok: true, email: res.email });
}
