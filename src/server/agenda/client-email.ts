import { and, asc, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { emailFromFicha, extractEmail } from "@/lib/client-email";
import { upsertFicha } from "@/server/bot/ficha";
import { getSettings } from "@/server/agenda/settings";
import { inviteClientToBooking } from "@/server/agenda/gcal/mirror";

/** El correo guardado de un contacto (en su ficha), o null. */
export async function getClientEmail(organizationId: string, contactId: string | null | undefined): Promise<string | null> {
  if (!contactId) return null;
  try {
    const row = (
      await getDb()
        .select({ ficha: schema.contact.ficha })
        .from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
        .limit(1)
    )[0];
    return emailFromFicha(row?.ficha ?? null);
  } catch {
    return null;
  }
}

/**
 * El cliente manda su correo DESPUÉS de agendar (el asistente se lo pidió en la confirmación): se guarda en su ficha
 * y, si el negocio invita por Google Calendar y su próxima cita tiene calendario conectado, se le manda la
 * invitación. Devuelve el texto de respuesta, o null si el mensaje no era para esto (el turno sigue normal).
 */
export async function processClientEmail(input: {
  organizationId: string;
  contactId: string;
  isTest: boolean;
  text: string | null | undefined;
}): Promise<string | null> {
  const email = extractEmail(input.text);
  if (!email) return null;
  const settings = await getSettings(input.organizationId);
  if (!settings.inviteClients) return null;

  const db = getDb();
  const booking = (
    await db
      .select()
      .from(schema.booking)
      .where(
        and(
          eq(schema.booking.organizationId, input.organizationId),
          eq(schema.booking.contactId, input.contactId),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.status, "agendada"),
          eq(schema.booking.isTest, input.isTest),
          gt(schema.booking.scheduledAt, new Date())
        )
      )
      .orderBy(asc(schema.booking.scheduledAt))
      .limit(1)
  )[0];
  // Sin una cita próxima, el correo es solo un dato que el cliente mencionó: el turno sigue normal.
  if (!booking) return null;

  await upsertFicha({ organizationId: input.organizationId, contactId: input.contactId, ficha: { correo: email } }).catch(() => null);
  const contactName =
    (
      await db
        .select({ name: schema.contact.name })
        .from(schema.contact)
        .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)))
        .limit(1)
    )[0]?.name ?? "";
  const invited = await inviteClientToBooking(booking, email, { contactName, timezone: settings.timezone });
  return invited
    ? `📧 ¡Listo! Te mandé la invitación de Google Calendar a ${email}. Revisa tu correo y acepta para que la cita quede en tu calendario ✅`
    : `📧 Gracias, ya guardé tu correo (${email}). Si no te llega la invitación, avísame y lo reviso 🙌`;
}
