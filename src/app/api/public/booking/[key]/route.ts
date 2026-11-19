import { apiError } from "@/lib/api";
import { clientIp } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { PUBLIC_BOOKING_LIMITS, publicBookSchema } from "@/lib/public-booking";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { bookPublic, getLinkByKey, PublicBookingError, publicOptions } from "@/server/agenda/public-booking";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ key: string }> };

/** Reserva pública: lo que se puede elegir (negocio, servicios, personas). Sin sesión; la llave del enlace es el secreto. */
export async function GET(req: Request, { params }: Params) {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!checkRateLimit(`pb:read:${clientIp(req.headers, "local")}`, PUBLIC_BOOKING_LIMITS.readIp).allowed) {
    return apiError(429, "rate_limited", "Demasiadas consultas. Espera un momento.");
  }
  const link = await getLinkByKey((await params).key);
  if (!link) return new Response(null, { status: 404 });
  return Response.json(await publicOptions(link));
}

/** Reserva pública: agenda la cita. 201 al crear (igual que el resto de la agenda). */
export async function POST(req: Request, { params }: Params) {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const ip = clientIp(req.headers, "local");
  if (!checkRateLimit(`pb:book-ip:${ip}`, PUBLIC_BOOKING_LIMITS.bookIp).allowed) {
    return apiError(429, "rate_limited", "Demasiados intentos. Espera unos minutos.");
  }
  const link = await getLinkByKey((await params).key);
  if (!link) return new Response(null, { status: 404 });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return apiError(422, "invalid_body", "Datos inválidos");
  }
  const parsed = publicBookSchema.safeParse(raw);
  if (!parsed.success) return apiError(422, "invalid_body", "Revisa los datos del formulario");
  const body = parsed.data;

  // Señuelo: un bot llena todo. Se responde como si hubiera salido bien, sin reservar nada.
  if (body.website) return Response.json({ label: "", calendarUrl: "" }, { status: 201 });

  const digits = body.phone.replace(/\D/g, "");
  if (
    !checkRateLimit(`pb:book-org:${link.organizationId}`, PUBLIC_BOOKING_LIMITS.bookOrg).allowed ||
    !checkRateLimit(`pb:book-phone:${link.organizationId}:${digits}`, PUBLIC_BOOKING_LIMITS.bookPhone).allowed
  ) {
    return apiError(429, "rate_limited", "Demasiados intentos. Escríbenos por WhatsApp.");
  }

  try {
    const result = await bookPublic(link, body);
    return Response.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof PublicBookingError) {
      const status = err.code === "slot_taken" || err.code === "already_booked" ? 409 : err.code === "not_found" ? 404 : 422;
      return apiError(status, err.code, err.message);
    }
    throw err;
  }
}
