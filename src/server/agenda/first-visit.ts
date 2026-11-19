import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Primera visita: el cliente NUEVO pasa primero con un grupo de personas que el negocio elige (se turnan una y una);
 * si lo RECOMENDARON con alguien en particular, se respeta. Sirve a cualquier giro (la primera valoración de una
 * clínica, la asesoría inicial de un despacho, la prueba de un salón): sin vocabulario de ninguno.
 *
 * La parte PURA va arriba (probada en tests/unit/agenda-primera-visita.test.ts); la consulta a la base, abajo.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** «me recomendaron», «me recomendó», «vengo recomendado», «me mandaron con», «me refirió»… */
const RECOMMENDED = /\b(recomend\w*|referid\w*|referenci\w*|me (?:mandaron|mando|enviaron|envio|sugirieron|sugirio|pasaron|paso)\b)/;

/** Títulos que preceden al nombre («la doctora Karla», «con el Dr. Pérez»): no cuentan como nombre. */
const TITLES = new Set(["dr", "dra", "doctor", "doctora", "lic", "licenciado", "licenciada", "ing", "arq", "mtro", "mtra", "especialista"]);

/**
 * La persona con la que le dijeron al cliente que se atendiera: en un mensaje que habla de una recomendación Y nombra a
 * alguien del equipo. Del más nuevo al más viejo. null = nadie recomendado (nombrar a alguien sin decir que lo
 * recomendaron NO cuenta).
 */
export function recommendedProfessional(textsNewestFirst: string[], names: string[]): string | null {
  for (const raw of textsNewestFirst) {
    const t = ` ${norm(raw)} `;
    if (!RECOMMENDED.test(t)) continue;
    const hits = names.filter((n) => {
      const full = norm(n);
      if (full.length >= 3 && t.includes(` ${full} `)) return true;
      const first = full.split(" ").find((w) => !TITLES.has(w)) ?? "";
      return first.length >= 4 && t.includes(` ${first} `);
    });
    if (hits.length === 1) return hits[0]!;
  }
  return null;
}

/**
 * De los profesionales libres, a quién le toca el cliente nuevo: SOLO entre el grupo de primera visita y por turnos
 * («una y una»): el que lleva más tiempo sin recibir un cliente nuevo (los que nunca, primero); a igual, el orden del
 * grupo. `lastFirstVisitAt` = cuándo agendó cada quien a su último cliente nuevo (ms). null si ninguno del grupo está libre.
 */
export function pickFirstVisitProfessional(
  freeIds: string[],
  poolIds: string[],
  lastFirstVisitAt: Map<string, number>
): string | null {
  const eligible = poolIds.filter((id) => freeIds.includes(id));
  if (eligible.length === 0) return null;
  return [...eligible].sort((a, b) => (lastFirstVisitAt.get(a) ?? 0) - (lastFirstVisitAt.get(b) ?? 0) || poolIds.indexOf(a) - poolIds.indexOf(b))[0]!;
}

/** Los nombres en una frase («Ana y Beto», «Ana, Beto y Carla»). */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

/** Lo que se le dice a un cliente nuevo que pidió a alguien sin que lo recomendaran. */
export function firstVisitRedirectText(poolNames: string[]): string {
  return (
    `Para tu primera visita te atiende ${joinNames(poolNames)} (se turnan). ` +
    `Si alguien te recomendó con una persona en particular, dímelo y te agendo con ella. ` +
    `¿Te muestro los horarios?`
  );
}

// ── Base de datos ────────────────────────────────────────────────────────────────────────────────────────────────────

const ACTIVE = ["agendada", "realizada"] as const;

/** Ids del grupo de primera visita ([] = el negocio no usa la regla). */
export async function getFirstVisitPool(organizationId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ ids: schema.organization.firstVisitProfessionalIds })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const ids = rows[0]?.ids;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
}

/**
 * ¿Es su primera visita? Ninguna otra cita con una persona (agendada o ya atendida) de ese contacto. Las canceladas y
 * las que no asistió no cuentan. `excludeBookingId` = la cita que se está moviendo. Dentro del Laboratorio también
 * cuentan las de prueba (los clientes simulados se ven entre sí); en lo real, nunca.
 */
export async function isFirstVisit(
  organizationId: string,
  contactId: string,
  opts?: { excludeBookingId?: string; includeTest?: boolean }
): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.booking.id })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.contactId, contactId),
          eq(schema.booking.kind, "session"),
          inArray(schema.booking.status, [...ACTIVE]),
          ...(opts?.excludeBookingId ? [ne(schema.booking.id, opts.excludeBookingId)] : []),
          ...(opts?.includeTest ? [] : [eq(schema.booking.isTest, false)])
        )
      )
    )
    .limit(1);
  return rows.length === 0;
}

/** Cuándo agendó cada profesional a su último cliente NUEVO (ms): la base de «una y una». */
export async function lastFirstVisitPerProfessional(
  organizationId: string,
  opts?: { includeTest?: boolean }
): Promise<Map<string, number>> {
  const outerReal = opts?.includeTest ? sql`` : sql`and b.is_test = false`;
  const innerReal = opts?.includeTest ? sql`` : sql`and p.is_test = false`;
  const res = await getDb().execute(sql`
    select b.professional_id as "professionalId", max(b.created_at) as "last"
    from booking b
    where b.organization_id = ${organizationId}
      and b.kind = 'session' and b.status in ('agendada', 'realizada')
      and b.professional_id is not null
      and not exists (
        select 1 from booking p
        where p.contact_id = b.contact_id and p.id <> b.id and p.kind = 'session'
          and p.status in ('agendada', 'realizada') and p.created_at < b.created_at ${innerReal}
      )
      ${outerReal}
    group by b.professional_id
  `);
  const rows = (Array.isArray(res) ? res : ((res as { rows?: unknown[] }).rows ?? [])) as { professionalId: string; last: string | Date }[];
  return new Map(rows.map((r) => [r.professionalId, new Date(r.last).getTime()]));
}
