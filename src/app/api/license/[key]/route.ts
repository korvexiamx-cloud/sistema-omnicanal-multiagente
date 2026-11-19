import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { effectiveStatus, graceUntil, isLicenseKey } from "@/lib/license-status";
import { getPlatform, platformOff404 } from "@/lib/platform-mode";
import { getLicenseByKey, touchLicenseSeen } from "@/server/admin/licenses";

export const dynamic = "force-dynamic";

const MESSAGES = {
  active: "Licencia activa",
  grace: "Pago vencido: regulariza tu suscripción para evitar la pausa del servicio",
  suspended: "Servicio pausado. Contacta a tu proveedor para reactivarlo",
} as const;

/**
 * Consulta de licencia de una instancia entregada. Sin sesión: la clave `lic_…` (32 hex) es el secreto. 30 consultas por
 * minuto por IP frenan el adivinar claves, y el formato se valida ANTES de tocar la base.
 */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  if (!getPlatform().adminApi) return platformOff404();
  const rate = checkRateLimit(`license:${clientIp(req.headers)}`, { windowMs: 60_000, max: 30 });
  if (!rate.allowed) {
    return Response.json(
      { status: "unknown", message: "Demasiadas consultas. Intenta de nuevo en un momento" },
      { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } }
    );
  }
  const { key } = await params;
  const r = isLicenseKey(key) ? await getLicenseByKey(key) : null;
  if (!r) return Response.json({ status: "unknown", message: "Licencia no válida" }, { status: 404 });

  await touchLicenseSeen(r.id, new URL(req.url).searchParams.get("v")?.slice(0, 40) || null);

  const status = effectiveStatus(r);
  return Response.json(
    {
      status,
      message: MESSAGES[status],
      plan: r.plan,
      due_date: r.dueDate,
      grace_until: graceUntil(r),
      brand: { name: r.name, color: r.brandColor, domain: r.domain },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
