import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { stampCard } from "@/server/loyalty/service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  count: z.number().int().min(-20).max(20).refine((n) => n !== 0, "count no puede ser 0"),
  note: z.string().trim().max(200).optional(),
  /** Día en que se puso el sello (AAAA-MM-DD). Sin él, es hoy. No puede ser futuro ni de hace más de un año. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")
    .optional(),
});

/** El día elegido a las 12:00 UTC (así cae en ese mismo día en cualquier zona de América). */
function stampMoment(date: string | undefined): Date | undefined | "invalid" {
  if (!date) return undefined;
  const at = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return "invalid";
  const now = Date.now();
  if (at.getTime() > now + 12 * 3600_000) return "invalid"; // futuro
  if (at.getTime() < now - 366 * 86_400_000) return "invalid"; // más de un año
  return at;
}

export const POST = withCapability("contacts_edit", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const at = stampMoment(body.data.date);
  if (at === "invalid") return apiError(422, "invalid_date", "La fecha del sello no puede ser futura ni de hace más de un año");
  const { date: _date, ...rest } = body.data;
  void _date;
  const r = await stampCard(session.organizationId, id, { ...rest, ...(at ? { at } : {}), actorUserId: session.userId });
  if (r === "not_found") return apiError(404, "not_found", "No existe esa tarjeta");
  if (r === "program_inactive") return apiError(409, "program_inactive", "El programa está pausado: actívalo para sellar");
  return Response.json({ card: r });
});
