import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { commitUsageCharge, getUsageCharge } from "@/server/ai/usage-charge";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Una fecha que viene de fuera: válida y no más allá de «ahora» (un minuto de margen por relojes distintos). */
function parseTo(raw: string | null): Date | null {
  if (raw === null) return new Date();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 60_000) return null;
  return d;
}

/**
 * Consumo de IA y voz pendiente de cobro (desde la última factura que lo cobró hasta `?to=`, por omisión ahora), con
 * multiplicadores y antes de IVA. El administrador lo suma a la factura de Stripe de cada renovación.
 */
export const GET = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const to = parseTo(new URL(req.url).searchParams.get("to"));
  if (!to) return apiError(422, "invalid_body", "`to` debe ser una fecha válida que no sea futura");
  return Response.json(await getUsageCharge(id, to));
});

const commitSchema = z.object({ to: z.string().min(1).max(40), ref: z.string().trim().min(1).max(200) });

/** Marca como cobrado hasta `to` (la factura `ref` ya lo trae). Idempotente por `ref`. */
export const POST = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, commitSchema);
  if (!body.ok) return body.response;
  const to = parseTo(body.data.to);
  if (!to) return apiError(422, "invalid_body", "`to` debe ser una fecha válida que no sea futura");
  return Response.json({ advanced: await commitUsageCharge(id, to, body.data.ref) });
});
