import { apiError } from "@/lib/api";
import { clientIp } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { PUBLIC_BOOKING_LIMITS } from "@/lib/public-booking";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { getLinkByKey, publicSlots } from "@/server/agenda/public-booking";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ key: string }> };

/** Reserva pública: los huecos libres de los próximos días (`?serviceId=&professionalId=`), agrupados por día. */
export async function GET(req: Request, { params }: Params) {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!checkRateLimit(`pb:read:${clientIp(req.headers, "local")}`, PUBLIC_BOOKING_LIMITS.readIp).allowed) {
    return apiError(429, "rate_limited", "Demasiadas consultas. Espera un momento.");
  }
  const link = await getLinkByKey((await params).key);
  if (!link) return new Response(null, { status: 404 });

  const url = new URL(req.url);
  const id = (name: string) => {
    const v = url.searchParams.get(name);
    return v && v.length <= 64 ? v : null;
  };
  const days = await publicSlots(link, { serviceId: id("serviceId"), professionalId: id("professionalId") });
  return Response.json({ days });
}
