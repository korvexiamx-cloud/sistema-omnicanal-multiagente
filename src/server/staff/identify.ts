import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { FB_PREFIX, IG_PREFIX, TG_PREFIX } from "@/server/inbox/identity";

/**
 * 020 — Modo staff: si quien escribe es un miembro del equipo (su teléfono o
 * Telegram ID coincide con un `agenda_professional` activo), el agente deja
 * de venderle y se comporta como asistente interno (`buildStaffSystemPrompt`,
 * `runStaffTurn` en pipeline.ts).
 *
 * `active` ("Atiende citas") NO se filtra: decide si la persona aparece al
 * agendar, no si es del equipo — un dueño que no atiende citas sigue siendo staff.
 *
 * Se apoya en `agenda_professional` porque es la única tabla que ya guarda
 * "teléfono/Telegram de un miembro" (pantalla Ajustes → Equipo) — no
 * depende de que la bandera `AGENDA` esté encendida, la fila existe igual.
 */

type StaffMatch = { id: string; name: string; staffPrompt: string | null };

/** El campo `telegram_id` acepta "123456789" o "@usuario" — se compara sin la @. */
export function sameTelegramId(stored: string, chatId: string): boolean {
  return stored.trim().replace(/^@/, "") === chatId.trim();
}

/**
 * El teléfono del contacto viene normalizado (dígitos, sin `+`); el del
 * profesional lo escribió una persona ("+00 000 000 0000", con espacios).
 * Comparar los últimos 10 dígitos tolera esa diferencia de formato y el
 * prefijo de país/troncal (52 vs 521 vs sin nada).
 */
export function samePhone(stored: string, contactPhone: string): boolean {
  const a = stored.replace(/\D/g, "").slice(-10);
  const b = contactPhone.replace(/\D/g, "").slice(-10);
  return a.length === 10 && a === b;
}

export async function findStaffProfessional(
  organizationId: string,
  contact: { channel: string; waIdentity: string; phone: string | null }
): Promise<StaffMatch | null> {
  const db = getDb();
  const pros = await db
    .select({
      id: schema.agendaProfessional.id,
      name: schema.agendaProfessional.name,
      telegramId: schema.agendaProfessional.telegramId,
      messengerId: schema.agendaProfessional.messengerId,
      instagramId: schema.agendaProfessional.instagramId,
      phone: schema.agendaProfessional.phone,
      staffPrompt: schema.agendaProfessional.staffPrompt,
    })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId));

  if (contact.channel === "telegram" && contact.waIdentity.startsWith(TG_PREFIX)) {
    const chatId = contact.waIdentity.slice(TG_PREFIX.length);
    const match = pros.find((p) => p.telegramId && sameTelegramId(p.telegramId, chatId));
    if (match) return { id: match.id, name: match.name, staffPrompt: match.staffPrompt };
  }

  if (contact.channel === "messenger" && contact.waIdentity.startsWith(FB_PREFIX)) {
    const id = contact.waIdentity.slice(FB_PREFIX.length);
    const match = pros.find((p) => p.messengerId && p.messengerId.trim() === id);
    if (match) return { id: match.id, name: match.name, staffPrompt: match.staffPrompt };
  }

  if (contact.channel === "instagram" && contact.waIdentity.startsWith(IG_PREFIX)) {
    const id = contact.waIdentity.slice(IG_PREFIX.length);
    const match = pros.find((p) => p.instagramId && p.instagramId.trim() === id);
    if (match) return { id: match.id, name: match.name, staffPrompt: match.staffPrompt };
  }

  if (contact.phone) {
    const match = pros.find((p) => p.phone && samePhone(p.phone, contact.phone!));
    if (match) return { id: match.id, name: match.name, staffPrompt: match.staffPrompt };
  }

  return null;
}
