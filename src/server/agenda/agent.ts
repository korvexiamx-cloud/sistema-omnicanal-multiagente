import {
  computeAvailabilityFor,
  computeLocationAvailability,
  getBookingAssignMode,
  lastProfessionalOfContact,
  settingsForPro,
  mergeProSlots,
  type ProSlot,
} from "@/server/agenda/availability";
import { normalizeParty, partyMinutes } from "@/lib/agenda-party";
import { formatDuration, formatMoney, rentalTotalCents } from "@/lib/rental";
import {
  listLocations,
  listProfessionals,
  listServices,
  matchByName,
  professionalsForService,
} from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";
import { condenseTimes, daysWithAgenda, spreadByDay } from "@/server/agenda/spread";
import { stripFiller } from "@/lib/reply-tidy";
import { replaceOffers } from "@/server/agenda/offers";
import {
  BookingError,
  cancelForConversation,
  createSessionBooking,
  describeBooking,
  findLastPastSession,
  findNextActiveSession,
  rescheduleForConversation,
  type BookingResult,
} from "@/server/agenda/service";
import { mentionsAnyName, wantsOtherPerson } from "@/lib/other-person-request";
import { effectiveTemplate, renderConfirmation } from "@/lib/booking-confirmation";
import { professionalPhotoFor } from "@/server/team/card";
import { addDaysISO, labelInTz, todayInTz } from "@/lib/time/slots";
import { parseRequestedDay } from "@/server/agenda/requested-day";
import { noteOutOfRangeAttempt } from "@/server/agenda/out-of-range";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  ASK_LOCATION,
  ASK_PROFESSIONAL,
  ASK_SERVICE,
  mentionedAll,
  pendingAgendaQuestion,
  recommendedFromOutbound,
  soleService,
} from "@/server/agenda/schedule-intent";
import { filterByDayPart, firstDayPart, parseRequestedTime } from "@/server/agenda/requested-time";
import { requestedTimeIsMissing } from "@/server/agenda/choose-slot";
import { buildServiceMenu, needsAreaMenu } from "@/server/agenda/service-menu";
import { closureOnDay } from "@/server/agenda/closures";
import {
  firstVisitRedirectText,
  getFirstVisitPool,
  isFirstVisit,
  recommendedProfessional,
} from "@/server/agenda/first-visit";
import { effectiveWeeklyHours, noSlotsNote } from "@/lib/closed-day";
import { detectUrgency } from "@/lib/urgency-intent";
import type { WeeklyHours } from "@/lib/pro-agenda";

/**
 * 015 — Lo que el agente incluido puede hacer con la agenda.
 *
 * Vive aquí y no en el pipeline para que el pipeline no aprenda de agendas: el
 * turno pide "ofrece" o "reserva" y recibe el texto que hay que mandar.
 *
 * Regla que atraviesa las dos operaciones: el modelo NO redacta horarios. Pide
 * ofrecer, y el motor pega las etiquetas reales. Si el modelo inventa un
 * instante al reservar, el motor lo rechaza y se re-ofrece — nunca se agenda
 * algo que el cliente no eligió.
 */

/** Cuántos DÍAS se le enseñan al cliente cuando NO pidió un día concreto: de cada uno, todos sus huecos libres. */
const SHOWN_DAYS = 2;
/** Tope de huecos de UN día puntual (se muestran todos los libres de ese día). */
const DAY_LIMIT = 48;
/** Cuántos se guardan como reservables cuando no pidió un día concreto (varios días, todos sus huecos). */
const OFFERED = 150;

type AgendaTurn = {
  /** Lo que hay que enviarle al cliente. */
  text: string;
  /** false ⇒ el motor no pudo; el turno sigue, sin agendar. */
  ok: boolean;
  /** Cita confirmada con un miembro del equipo: el pipeline puede mandar su tarjeta después del texto. */
  professionalUserId?: string | null;
  /** Foto de quien atiende (si su perfil la permite): el texto se manda como pie de esa foto. */
  photo?: { data: Buffer; mimeType: string } | null;
};

/** " — $600 por hora" cuando el lugar tiene tarifa. */
function priceHint(l: { hourlyPriceCents: number | null; priceCurrency: string }): string {
  return l.hourlyPriceCents != null ? ` — ${formatMoney(l.hourlyPriceCents, l.priceCurrency)} por hora` : "";
}

/** Categoría del Catálogo de cada artículo (id → categoría): las «áreas» del menú de servicios. */
export async function serviceCategories(organizationId: string): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({ id: schema.catalogItem.id, category: schema.catalogItem.category })
    .from(schema.catalogItem)
    .where(eq(schema.catalogItem.organizationId, organizationId))
    .catch(() => [] as { id: string; category: string | null }[]);
  return new Map(rows.flatMap((r) => (r.category?.trim() ? [[r.id, r.category.trim()] as [string, string]] : [])));
}

/** El grupo de primera visita si ESTE contacto es nuevo y el negocio usa la regla; [] en cualquier otro caso (o si falla). */
async function firstVisitGroup(organizationId: string, contactId: string, includeTest: boolean, professionalIds: string[]): Promise<string[]> {
  try {
    const pool = (await getFirstVisitPool(organizationId)).filter((id) => professionalIds.includes(id));
    if (pool.length === 0) return [];
    return (await isFirstVisit(organizationId, contactId, { includeTest })) ? pool : [];
  } catch (err) {
    console.warn(`[agenda] primera visita: no pude consultar la regla: ${err}`);
    return [];
  }
}

/** De la conversación: si es del Laboratorio (Probar agente) y de qué contacto. Sin conversación, no es de prueba. */
async function conversationContext(
  organizationId: string,
  conversationId: string | null | undefined
): Promise<{ isTest: boolean; contactId: string | null }> {
  if (!conversationId) return { isTest: false, contactId: null };
  const [row] = await getDb()
    .select({ isTest: schema.conversation.isTest, contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(and(eq(schema.conversation.id, conversationId), eq(schema.conversation.organizationId, organizationId)))
    .limit(1);
  return { isTest: row?.isTest ?? false, contactId: row?.contactId ?? null };
}

export async function offerSlots(input: {
  organizationId: string;
  conversationId: string;
  intro?: string;
  /** Nombre del servicio que quiere el cliente (si el negocio tiene servicios). */
  service?: string;
  /** Nombre del profesional que pidió el cliente, si pidió uno. */
  professional?: string;
  /** Nombre EXACTO del lugar (salón, sala…) que quiere reservar, si el negocio renta lugares. */
  location?: string;
  /** Duración que quiere (minutos) cuando reserva un lugar y el lugar admite varias. */
  minutes?: number;
  /**
   * Día EXACTO que el cliente nombró (YYYY-MM-DD, zona del negocio). Sin
   * esto se ofrece el catálogo cercano de siempre; con esto se consulta la
   * disponibilidad REAL de ese día puntual — así "el viernes 3 de octubre"
   * no se contesta de memoria con lo que ya se enseñó antes.
   */
  day?: string;
  /**
   * Mensajes recientes del cliente, del más nuevo al más viejo. Si alguno
   * nombra una fecha ("mañana", "el viernes", "27 de noviembre") la primera que
   * se reconozca, calculada por código, manda sobre `day`: el modelo a veces la
   * omite o la calcula mal, y el cliente puede haberla dicho un mensaje antes
   * ("sí, dime los horarios" ya no la repite).
   */
  customerTexts?: string[];
  /** Personas que van en la cita, si el cliente dijo que van varias (alarga la duración según el servicio). */
  people?: number;
}): Promise<AgendaTurn> {
  const settings = await getSettings(input.organizationId);
  // Laboratorio (Probar agente): los clientes simulados deben verse entre sí; con clientes reales las pruebas no cuentan.
  const convo = await conversationContext(input.organizationId, input.conversationId);
  const includeTest = convo.isTest;
  const now = new Date();
  const today = todayInTz(now, settings.timezone);
  let requestedDay: string | null = null;
  for (const text of input.customerTexts ?? []) {
    requestedDay = parseRequestedDay(text, today);
    if (requestedDay) break;
  }
  const dayInput = requestedDay ?? input.day;
  const services = await listServices(input.organizationId, { onlyActive: true });
  const professionals = await listProfessionals(input.organizationId, { onlyActive: true });

  // Lugares que se reservan directamente (salón, sala…): no intervienen personas.
  const bookable = (await listLocations(input.organizationId, { onlyActive: true })).filter((l) => l.bookable);
  let loc = matchByName(bookable, input.location);
  // Un negocio que SOLO renta lugares (sin servicios ni personas): con un único lugar no hay nada que preguntar.
  if (!loc && bookable.length === 1 && services.length === 0 && professionals.length === 0) loc = bookable[0]!;
  if (!loc && bookable.length > 0 && (input.location?.trim() || (services.length === 0 && professionals.length === 0))) {
    const lista = bookable.map((l) => `➡️ ${l.name}${priceHint(l)}`).join("\n");
    return { ok: false, text: `${ASK_LOCATION}\n${lista}` };
  }
  let minutes = 0;
  if (loc) {
    const options = loc.rentalMinutes;
    const wanted = Math.round(Number(input.minutes));
    if (Number.isFinite(wanted) && options.includes(wanted)) minutes = wanted;
    else if (options.length === 1) minutes = options[0]!;
    else {
      const lista = options.map((m) => `➡️ ${formatDuration(m)}${loc!.hourlyPriceCents != null ? ` — ${formatMoney(rentalTotalCents(loc!.hourlyPriceCents, m), loc!.priceCurrency)}` : ""}`).join("\n");
      return { ok: false, text: `¿Por cuánto tiempo quieres ${loc.name}?\n${lista}` };
    }
  }

  // Con servicios dados de alta, la duración depende de lo que va a hacerse: no
  // se ofrece un horario hasta saber qué es. Se le pregunta con la lista real.
  // Con cita activa (reagendar / cambiar de persona) el servicio ya se sabe: no se le vuelve a preguntar.
  const activeSession = loc
    ? null
    : await findNextActiveSession({ organizationId: input.organizationId, conversationId: input.conversationId });
  let service = loc
    ? null
    : matchByName(services, input.service) ??
      (activeSession?.serviceName ? matchByName(services, activeSession.serviceName) : null) ??
      soleService(services);
  // «Sí quiero agendar» tras una ficha: el servicio es el que se le acaba de recomendar (lo decide el código,
  // venga la acción del modelo sin servicio o del atajo de agendar). Si lo último fue la pregunta de servicio, no.
  if (!loc && !service && services.length > 0 && input.conversationId) {
    // La ficha del catálogo sale como foto/video con el texto en el PIE del archivo (`text` queda vacío).
    const recent = await getDb()
      .select({ text: schema.message.text, caption: schema.mediaAsset.caption })
      .from(schema.message)
      .leftJoin(schema.mediaAsset, eq(schema.mediaAsset.id, schema.message.mediaAssetId))
      .where(and(eq(schema.message.conversationId, input.conversationId), eq(schema.message.direction, "out")))
      .orderBy(desc(schema.message.createdAt))
      .limit(3)
      .catch(() => [] as { text: string | null; caption: string | null }[]);
    const texts = recent.map((m) => m.text || m.caption || "").filter(Boolean);
    if (texts.length > 0 && !pendingAgendaQuestion(texts[0])) {
      const name = recommendedFromOutbound(services.map((s) => s.name), texts);
      if (name) service = matchByName(services, name);
    }
  }
  // Dos servicios en una misma petición («limpieza y también valoración»): solo se agenda UNO por cita (una sola cita activa
  // por contacto). Antes se quedaba con el primero y soltaba el otro sin avisar: se le dice y escoge con cuál empezar.
  if (!loc && !activeSession) {
    const asked = mentionedAll(services.map((s) => s.name), input.customerTexts?.[0]);
    if (asked.length >= 2) {
      return {
        ok: false,
        text:
          `${ASK_SERVICE}\n` +
          `Puedo agendar un servicio por cita. Pediste varios; dime con cuál empezamos y, cuando termine esa cita, te agendo el siguiente:\n` +
          asked.map((n) => `➡️ ${n}`).join("\n"),
      };
    }
  }
  if (!loc && services.length > 0 && !service) {
    // Con decenas de servicios no cabe una sola lista: primero el área (categoría del Catálogo), luego sus servicios.
    const categories = needsAreaMenu(services.length) ? await serviceCategories(input.organizationId) : new Map<string, string>();
    return {
      ok: false,
      text: buildServiceMenu({
        header: ASK_SERVICE,
        services: services.map((s) => ({
          name: s.name,
          durationMinutes: s.durationMinutes,
          category: s.catalogItemId ? categories.get(s.catalogItemId) ?? null : null,
        })),
        customerText: input.customerTexts?.[0],
      }),
    };
  }
  const partySize = loc ? 1 : normalizeParty(input.people);
  // Un grupo puede alargar la cita (según el servicio): los huecos se calculan con la duración TOTAL.
  const offerService =
    service && partySize > 1
      ? { ...service, durationMinutes: partyMinutes(service.durationMinutes, service.extraMinutesPerPerson, partySize) }
      : service;
  let pro = loc ? null : matchByName(professionals, input.professional);
  // Con cita activa, si pide «otra persona» sin nombrarla, se le dice quiénes más pueden atenderlo
  // (lista real del sistema) en vez de volver a ofrecer horarios de la misma persona.
  // El modelo a veces fija por su cuenta a alguien al oír «otra persona»: lo que cuenta es si el CLIENTE nombró a alguien.
  if (
    !loc &&
    activeSession?.professionalId &&
    wantsOtherPerson(input.customerTexts?.[0]) &&
    !mentionsAnyName(input.customerTexts?.[0], professionals.map((p) => p.name))
  ) {
    const others = professionalsForService(professionals, service).filter((p) => p.id !== activeSession.professionalId);
    if (others.length === 0) {
      return {
        ok: false,
        text: "Por ahora solo puede atenderte la misma persona de tu cita. ¿Quieres que te muestre otros horarios con ella?",
      };
    }
    return {
      ok: false,
      text: `Con gusto. Además de quien te atiende ahora, puede atenderte:\n${others.map((p) => `➡️ ${p.name}`).join("\n")}\n¿Con quién prefieres?`,
    };
  }
  // Con cita activa y sin nombrar a nadie, los horarios son de SU profesional: así lo que se le
  // ofrece es lo que de verdad puede moverse. Para cambiar de persona la nombra (o el agente la fija).
  if (!loc && !pro && !input.professional?.trim() && activeSession?.professionalId) {
    pro = professionals.find((p) => p.id === activeSession.professionalId) ?? null;
  }
  // Modo «a su profesional de siempre»: un cliente que ya fue atendido y no nombró a nadie ve la agenda de ESA persona
  // (la intro lo dice: «con X»). Antes se le ofrecía la mezcla de todos y al elegir una hora el sistema asignaba a quien
  // estuviera libre, aunque no fuera quien lo atendía. Cambiar siempre es posible: si pide «otra persona» se le dice
  // quiénes más atienden, y si nombra a alguien se respeta a quien nombró.
  let pinnedHabitual: string | null = null;
  if (!loc && !pro && !input.professional?.trim() && !activeSession && professionals.length > 1 && input.conversationId) {
    if ((await getBookingAssignMode(input.organizationId)) === "cliente_habitual") {
      const [conv] = await getDb()
        .select({ contactId: schema.conversation.contactId })
        .from(schema.conversation)
        .where(and(eq(schema.conversation.id, input.conversationId), eq(schema.conversation.organizationId, input.organizationId)))
        .limit(1);
      const habitualId = conv ? await lastProfessionalOfContact(input.organizationId, conv.contactId) : null;
      const habitual = habitualId ? professionalsForService(professionals, service).find((p) => p.id === habitualId) : undefined;
      const latest = input.customerTexts?.[0];
      const namesSomeone = mentionsAnyName(latest, professionals.map((p) => p.name));
      if (habitual && !namesSomeone) {
        if (wantsOtherPerson(latest)) {
          const others = professionalsForService(professionals, service).filter((p) => p.id !== habitual.id);
          if (others.length > 0) {
            return {
              ok: false,
              text: `Con gusto. Además de ${habitual.name}, puede atenderte:\n${others.map((p) => `➡️ ${p.name}`).join("\n")}\n¿Con quién prefieres?`,
            };
          }
        } else {
          pro = habitual;
          pinnedHabitual = habitual.name;
        }
      }
    }
  }
  if (!loc && input.professional?.trim() && professionals.length > 0 && !pro) {
    const lista = professionals.map((p) => `➡️ ${p.name}`).join("\n");
    return { ok: false, text: `${ASK_PROFESSIONAL}\n${lista}` };
  }

  // Primera visita: el cliente NUEVO pasa primero con el grupo que eligió el negocio (se turnan). Si lo recomendaron con
  // alguien, se respeta; si pide a otra persona sin decir que lo recomendaron, se le explica. Sin grupo configurado no hace nada.
  let firstVisitPool: string[] | undefined;
  const firstVisitRule =
    !loc && !activeSession && professionals.length > 1 && convo.contactId
      ? await firstVisitGroup(input.organizationId, convo.contactId, includeTest, professionals.map((p) => p.id))
      : [];
  if (firstVisitRule.length > 0) {
    const pool = firstVisitRule;
    const recommended = recommendedProfessional(input.customerTexts ?? [], professionals.map((p) => p.name));
    const recommendedPro = recommended ? matchByName(professionals, recommended) : null;
    if (recommendedPro) {
      pro = recommendedPro;
    } else if (pro && !pool.includes(pro.id)) {
      return { ok: false, text: firstVisitRedirectText(professionals.filter((p) => pool.includes(p.id)).map((p) => p.name)) };
    } else if (!pro) {
      firstVisitPool = pool;
    }
  }

  // Pidió a alguien que NO da ese servicio: se le dice quién sí (antes salía un «ya no hay horarios» engañoso).
  if (!loc && pro && service) {
    const givers = professionalsForService(professionals, service);
    if (givers.length > 0 && !givers.some((p) => p.id === pro!.id)) {
      return {
        ok: false,
        text:
          `${pro.name} no atiende ${service.name}. Ese servicio lo atienden:\n${givers.map((p) => `➡️ ${p.name}`).join("\n")}\n` +
          "¿Con quién prefieres agendar?",
      };
    }
  }

  // Día puntual pedido por el cliente: se valida contra el horizonte real
  // configurado (`maxDaysAhead`) en vez de dejar que el modelo lo adivine.
  let fromISO: string | undefined;
  let toISO: string | undefined;
  if (dayInput?.trim()) {
    const day = dayInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      return {
        ok: false,
        text: "No me quedó clara esa fecha, ¿me la repites? (por ejemplo: 3 de octubre)",
      };
    }
    const today = todayInTz(now, settings.timezone);
    // Hasta dónde se puede agendar: la regla de la persona pedida o, sin nombre, la más amplia de quienes atienden.
    const horizonDays = pro
      ? settingsForPro(settings, pro).maxDaysAhead
      : Math.max(
          ...(professionals.length > 0 ? professionalsForService(professionals, service) : []).map(
            (p) => settingsForPro(settings, p).maxDaysAhead
          ),
          settings.maxDaysAhead
        );
    const horizon = addDaysISO(today, horizonDays);
    if (day < today) {
      return { ok: false, text: "Esa fecha ya pasó. ¿Qué otro día te gustaría?" };
    }
    if (day > horizon) {
      return {
        ok: false,
        text: `Por ahora solo puedo agendar hasta ${horizonDays} día${horizonDays === 1 ? "" : "s"} de anticipación. ¿Te gustaría otra fecha dentro de ese rango?`,
      };
    }
    fromISO = day;
    toISO = day;
    // Pidió un día cerrado o una hora fuera del horario: se avisa al dueño (sin esperar; nunca frena la respuesta).
    void noteOutOfRangeAttempt({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      settings,
      day,
      texts: input.customerTexts ?? [],
      professionals,
      service,
      pro,
      loc,
    });
  }

  let all: ProSlot[] = loc
    ? (
        await computeLocationAvailability(input.organizationId, loc, {
          settings,
          now,
          durationMinutes: minutes,
          fromISO,
          toISO,
        })
      ).map((slot) => ({ ...slot, professionalId: null }))
    : await computeAvailabilityFor(input.organizationId, {
        settings,
        now,
        service: offerService,
        professionalId: pro?.id ?? null,
        fromISO,
        toISO,
        // Sin día pedido: solo lo próximo de cada persona, no el año entero (escala a muchas personas).
        limit: dayInput ? undefined : OFFERED,
        // Sin colapsar: si el sistema elige a una persona, debe verse TODA su agenda
        // (el merge deja cada hora a nombre de quien aparece primero en la lista).
        merge: false,
        onlyProfessionalIds: firstVisitPool,
        includeTest,
        // Agrupar citas (opcional del negocio): salvo que el cliente ya pidió una hora o una parte del día.
        cluster: !(firstDayPart(input.customerTexts) || (input.customerTexts ?? []).some((t) => parseRequestedTime(t))),
      });
  // Lo que ve quien no eligió a nadie: una sola vez cada hora.
  const unmerged = all;
  all = mergeProSlots(unmerged);
  // «Por la mañana», «a primera hora», «en la tarde»…: se ofrece solo esa parte
  // del día (el modelo no la filtra y el cliente recibía el día completo).
  all = filterByDayPart(all, firstDayPart(input.customerTexts), settings.timezone);
  // Con un día puntual se guardan TODOS sus huecos libres (no solo 3): es un
  // solo día, no hay "otros días" entre los que repartir.
  let spread = spreadByDay(all, {
    timezone: settings.timezone,
    limit: dayInput ? DAY_LIMIT : OFFERED,
    perDay: DAY_LIMIT,
    now,
  });

  // El día pedido no tiene lugar: en vez de un «no tengo horarios» seco, se explica por qué (cerrado, lleno), con la
  // explicación que el negocio escribió, y se ofrece lo más cercano. Con dolor o prisa se dice con empatía y a dónde acudir.
  let noDayNote: string | null = null;
  if (spread.length === 0 && dayInput) {
    const relevant = pro ? [pro] : professionalsForService(professionals, service);
    const nearest = loc
      ? (
          await computeLocationAvailability(input.organizationId, loc, { settings, now, durationMinutes: minutes })
        ).map((slot) => ({ ...slot, professionalId: null }))
      : mergeProSlots(
          await computeAvailabilityFor(input.organizationId, {
            settings,
            now,
            service: offerService,
            professionalId: pro?.id ?? null,
            limit: OFFERED,
            merge: false,
            onlyProfessionalIds: firstVisitPool,
            includeTest,
          })
        );
    const nearestSpread = spreadByDay(nearest, { timezone: settings.timezone, limit: OFFERED, perDay: DAY_LIMIT, now });
    const urgency = detectUrgency(input.customerTexts);
    const closure = await closureOnDay(input.organizationId, dayInput, settings.timezone).catch(() => null);
    noDayNote = noSlotsNote({
      closure: closure ? { reason: closure.notes } : null,
      dayISO: dayInput,
      hours: effectiveWeeklyHours(settings.weeklyHours as WeeklyHours, relevant.map((p) => p.weeklyHours)),
      closedDaysNote: settings.closedDaysNote,
      urgency,
      hasAlternatives: nearestSpread.length > 0,
    });
    if (nearestSpread.length === 0) return { ok: false, text: noDayNote };
    spread = nearestSpread;
  }

  if (spread.length === 0) {
    // Agenda llena no es un error: es una respuesta que el cliente entiende.
    // Sin huecos NO se manda el `intro` del modelo: es una frase de entrada
    // ("te ofrezco algunos horarios…") que promete algo que no llega.
    return {
      ok: false,
      text: dayInput
        ? `No tengo horarios libres ese día${loc ? ` en ${loc.name}` : service ? ` para ${service.name}` : ""}. ¿Te gustaría que te ofrezca otra fecha?`
        : `Por ahora no tengo horarios libres${loc ? ` en ${loc.name}` : pro ? ` con ${pro.name}` : ""}${service ? ` para ${service.name}` : ""}. Déjame confirmarlo con el equipo y te aviso.`,
    };
  }

  // Se REGISTRA todo el catálogo, no solo lo que se enseña: si el cliente pide
  // otro día, el agente tiene alternativas legítimas que aceptar.
  await replaceOffers(
    input.organizationId,
    input.conversationId,
    spread.map((s) => ({
      startUtc: s.startUtc,
      label: s.label,
      serviceName: loc ? loc.name : service?.name ?? null,
      durationMinutes: loc ? minutes : offerService?.durationMinutes ?? null,
      professionalId: pro?.id ?? null,
      locationId: loc?.id ?? null,
      partySize,
    }))
  );

  // Se enseñan TODOS los huecos libres (de ese día, si pidió uno), agrupados
  // por día en una línea cada uno para que el mensaje siga siendo legible.
  // Sin día pedido: los primeros días con agenda, completos (no un recorte de unos cuantos horarios).
  const firstDays = new Set(daysWithAgenda(spread).slice(0, SHOWN_DAYS));
  const shown = dayInput && !noDayNote ? spread : spread.filter((s) => firstDays.has(s.dayIso));
  const byDay = new Map<string, string[]>();
  for (const s of shown) {
    const times = byDay.get(s.dayLabel);
    if (times) times.push(s.time);
    else byDay.set(s.dayLabel, [s.time]);
  }
  // Una lista por día: encabezado con el día y una hora por línea (no todo corrido).
  // Un día con demasiadas horas se condensa (:00 y :30, luego solo :00); todas siguen siendo reservables.
  let anyHidden = false;
  const lista = [...byDay]
    .map(([dayLabel, times]) => {
      // Corto: sin día pedido bastan unas cuantas horas por día (el cliente pide otra y se agenda igual).
      const { shown: some, hidden } = condenseTimes(times, dayInput ? 12 : 6);
      if (hidden > 0) anyHidden = true;
      return `📅 ${dayLabel}\n${some.map((t) => `➡️ ${t}`).join("\n")}`;
    })
    .join("\n\n") + (anyHidden ? "\n\nHay más horarios; dime la hora que prefieras." : "");
  const quien = pro ? ` con ${pro.name}` : "";
  const que = loc ? ` para ${loc.name} (${formatDuration(minutes)})` : service ? ` para ${service.name}${partySize > 1 ? ` (${partySize} personas${offerService && offerService.durationMinutes !== service.durationMinutes ? `, ${formatDuration(offerService.durationMinutes)}` : ""})` : ""}` : "";
  // El modelo a veces escribe los horarios él mismo en su intro y salen duplicados
  // junto a los reales: una intro con horas o viñetas se descarta.
  // «Esa hora no está disponible» la decide el CÓDIGO (abajo): si el modelo la copió de un mensaje anterior, se quita.
  const modelIntro = input.intro?.trim()
    ? stripFiller(input.intro.trim().replace(/^Esa hora no est[aá] disponible[.!]?\s*/i, "")) || undefined
    : undefined;
  const intro =
    modelIntro && !/\d{1,2}:\d{2}|•|➡️|➜|→/.test(modelIntro)
      ? modelIntro
      : `Tengo estos horarios disponibles${que}${quien}:`;
  const total =
    loc && loc.hourlyPriceCents != null
      ? `\nTotal por ${formatDuration(minutes)}: ${formatMoney(rentalTotalCents(loc.hourlyPriceCents, minutes), loc.priceCurrency)}.`
      : "";
  // Con el día pedido sin lugar, la nota explica y ya presenta los horarios cercanos: no se antepone otra intro.
  // Se eligió a la persona de siempre por el cliente: se le recuerda que puede cambiar.
  // Pidió una hora y no está entre las que se enseñan: se le dice (antes solo veía otras horas, sin explicación).
  const horaNoDisponible =
    !noDayNote &&
    requestedTimeIsMissing({
      text: input.customerTexts?.[0],
      shown: shown.map((s) => ({ dayIso: s.dayIso, time: s.time })),
      dayIso: dayInput && /^\d{4}-\d{2}-\d{2}$/.test(dayInput.trim()) ? dayInput.trim() : shown[0]?.dayIso,
    })
      ? "Esa hora no está disponible. "
      : "";
  const cambio = pinnedHabitual ? "\n\nSi prefieres con otra persona, dímelo." : "";
  return { ok: true, text: `${noDayNote ?? `${horaNoDisponible}${intro}`}\n\n${lista}${total}${cambio}` };
}

/**
 * El mensaje de confirmación de una cita (agendada o movida): la plantilla del
 * negocio —o la de por defecto— llena con los datos reales de la cita. Para la
 * reserva de un lugar se agregan duración y total.
 */
/** La foto de quien atiende la cita (solo si su perfil la permite); null si no hay. */
async function photoOf(organizationId: string, result: BookingResult) {
  const professionalId = result.booking.professionalId;
  return professionalId ? await professionalPhotoFor(organizationId, professionalId) : null;
}

async function confirmationText(
  organizationId: string,
  result: BookingResult,
  modelText?: string,
  kind: "confirmation" | "reschedule" = "confirmation"
): Promise<string> {
  const settings = await getSettings(organizationId);
  const data = await describeBooking(organizationId, result.booking);
  const custom = kind === "reschedule" ? settings.rescheduleMessage : settings.confirmationMessage;
  const body = renderConfirmation(effectiveTemplate(custom, kind), data);
  const extra = [
    result.locationName ? `Duración: ${formatDuration(result.booking.durationMinutes)}` : null,
    result.locationTotal ? `Total: ${formatMoney(result.locationTotal.cents, result.locationTotal.currency)}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const text = [body, extra].filter(Boolean).join("\n");
  return text || modelText?.trim() || `¡Listo! Tu cita quedó para ${result.label}.`;
}

export async function bookSlot(input: {
  organizationId: string;
  conversationId: string;
  startUtc: string;
  confirmation?: string;
}): Promise<AgendaTurn> {
  try {
    const result = await createSessionBooking({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      startUtc: input.startUtc,
      source: "ai",
      requireOffer: true,
    });

    const base = await confirmationText(input.organizationId, result, input.confirmation);
    const photo = await photoOf(input.organizationId, result);
    if (result.meetingLink) {
      // Si la plantilla del negocio no incluye {enlace}, el enlace no se pierde.
      const withLink = base.includes(result.meetingLink) ? base : `${base}\nEnlace: ${result.meetingLink}`;
      return { ok: true, text: withLink, professionalUserId: result.professionalUserId, photo };
    }
    if (result.linkPending) {
      // La cita existe; el enlace no. No se promete lo que no se tiene.
      return {
        ok: true,
        text: `${base}\nEn un momento te comparto el enlace por aquí.`,
        professionalUserId: result.professionalUserId,
        photo,
      };
    }
    return { ok: true, text: base, professionalUserId: result.professionalUserId, photo };
  } catch (err) {
    if (!(err instanceof BookingError)) throw err;

    // Ya tiene una cita activa: no se agenda otra. Se le dice cuál es y que puede moverla o cancelarla.
    if (err.code === "already_booked") {
      return {
        ok: false,
        text: `Ya tienes una cita agendada${err.existingLabel ? ` para ${err.existingLabel}` : ""}. Si quieres cambiarla a otro horario o cancelarla, dímelo y con gusto lo hago.`,
      };
    }

    // Se ocupó o el modelo inventó la hora: en ambos casos se re-ofrece con
    // datos reales en vez de discutir con el cliente.
    if (err.slots.length > 0) {
      // Se ocupó con la persona pedida pero otra sigue libre a esa misma hora: se le da a escoger.
      if (err.code === "slot_taken" && err.otherPerson) {
        const { name, requestedName, label } = err.otherPerson;
        const con = requestedName ? ` con ${requestedName}` : "";
        const rest = err.slots
          .slice(1, 7)
          .map((s) => `➡️ ${s.label}`)
          .join("\n");
        return {
          ok: false,
          text:
            `Ese horario${con} se acaba de ocupar, ¡perdón! Pero a esa misma hora (${label}) tengo disponible a ${name}.\n\n` +
            `¿Prefieres agendar con ${name} a esa hora${requestedName ? `, o seguir con ${requestedName} en otro horario?` : "?"}` +
            (rest && requestedName ? `\nCon ${requestedName} tengo:\n${rest}` : ""),
        };
      }
      const lista = err.slots
        .slice(0, 6)
        .map((s) => `➡️ ${s.label}`)
        .join("\n");
      const disculpa =
        err.code === "slot_taken"
          ? "Se me acaba de ocupar ese horario, ¡perdón!"
          : "Déjame confirmarte los horarios que tengo:";
      return { ok: false, text: `${disculpa}\n${lista}` };
    }
    return {
      ok: false,
      text: "No pude agendarlo en este momento. Lo reviso con el equipo y te confirmo.",
    };
  }
}

/**
 * La cita activa del cliente, lista para el prompt: así el agente sabe si hay
 * algo que mover o cancelar y con quién es (para ofrecerle horarios de ESA
 * misma persona). null si no tiene ninguna.
 */
export async function describeLastPastBooking(input: {
  organizationId: string;
  conversationId: string;
}): Promise<{ label: string; serviceName: string | null; professionalName: string | null } | null> {
  const booking = await findLastPastSession(input);
  if (!booking) return null;
  const settings = await getSettings(input.organizationId);
  const pros = booking.professionalId ? await listProfessionals(input.organizationId, { onlyActive: true }) : [];
  return {
    label: labelInTz(booking.scheduledAt.toISOString(), settings.timezone),
    serviceName: booking.serviceName ?? null,
    professionalName: pros.find((p) => p.id === booking.professionalId)?.name ?? null,
  };
}

/** La cita activa del cliente, lista para el prompt (ver arriba). */
export async function describeNextBooking(input: {
  organizationId: string;
  conversationId: string;
}): Promise<{ label: string; serviceName: string | null; professionalName: string | null } | null> {
  const booking = await findNextActiveSession(input);
  if (!booking) return null;
  const settings = await getSettings(input.organizationId);
  const pros = booking.professionalId
    ? await listProfessionals(input.organizationId, { onlyActive: true })
    : [];
  return {
    label: labelInTz(booking.scheduledAt.toISOString(), settings.timezone),
    serviceName: booking.serviceName ?? null,
    professionalName: pros.find((p) => p.id === booking.professionalId)?.name ?? null,
  };
}

/** Reagendar: mueve la cita activa a un horario que el sistema ya ofreció. */
export async function rescheduleSlot(input: {
  organizationId: string;
  conversationId: string;
  startUtc: string;
  confirmation?: string;
}): Promise<AgendaTurn> {
  try {
    const result = await rescheduleForConversation({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      startUtc: input.startUtc,
    });
    const base = await confirmationText(input.organizationId, result, input.confirmation, "reschedule");
    // La foto solo sale si cambió la persona: con la misma, el cliente ya la recibió al agendar.
    const photo = result.professionalChanged ? await photoOf(input.organizationId, result) : null;
    if (result.meetingLink && !base.includes(result.meetingLink)) return { ok: true, text: `${base}\nEnlace: ${result.meetingLink}`, photo };
    return { ok: true, text: base, photo };
  } catch (err) {
    if (!(err instanceof BookingError)) throw err;
    if (err.code === "not_found") {
      return {
        ok: false,
        text: "No encuentro una cita activa a tu nombre para moverla. ¿Quieres que te agende una nueva?",
      };
    }
    // Horario ocupado o no ofrecido: se re-ofrece con datos reales, nunca se mueve a ciegas.
    if (err.slots.length > 0) {
      const lista = err.slots
        .slice(0, 6)
        .map((s) => `➡️ ${s.label}`)
        .join("\n");
      const disculpa =
        err.code === "slot_taken"
          ? "Se me acaba de ocupar ese horario, ¡perdón!"
          : "Déjame confirmarte los horarios que tengo:";
      return { ok: false, text: `${disculpa}\n${lista}` };
    }
    if (err.code === "slot_taken") {
      return {
        ok: false,
        text: "Ese horario ya no está libre con quien te atiende. ¿Quieres que te muestre otros horarios con esa misma persona, o prefieres que te atienda alguien más?",
      };
    }
    return {
      ok: false,
      text: "No pude mover tu cita en este momento. Lo reviso con el equipo y te confirmo.",
    };
  }
}

/** Cancelar: cancela la cita activa del cliente (idempotente a nivel de servicio). */
export async function cancelSlot(input: {
  organizationId: string;
  conversationId: string;
  confirmation?: string;
}): Promise<AgendaTurn> {
  try {
    const { booking, label } = await cancelForConversation({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
    });
    // El mensaje de cancelación es del negocio (o el de por defecto), con los datos reales de la cita.
    const settings = await getSettings(input.organizationId);
    const data = await describeBooking(input.organizationId, booking);
    const body = renderConfirmation(effectiveTemplate(settings.cancelMessage, "cancel"), data);
    return {
      ok: true,
      text: body || input.confirmation?.trim() || `Listo, cancelé tu cita del ${label}. Cuando quieras agendar de nuevo, aquí estoy.`,
    };
  } catch (err) {
    if (!(err instanceof BookingError)) throw err;
    return {
      ok: false,
      text: "No encuentro una cita activa a tu nombre. Si crees que es un error, una persona del equipo lo revisa.",
    };
  }
}
