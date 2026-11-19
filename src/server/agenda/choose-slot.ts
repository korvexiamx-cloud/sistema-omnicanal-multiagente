import { dayIsoInTz } from "@/lib/time/slots";
import { isCourtesyOnly } from "@/server/email/parse";
import { parseRequestedDay } from "@/server/agenda/requested-day";
import { localHHMM, parseRequestedTime } from "@/server/agenda/requested-time";

/**
 * Qué horario eligió el cliente: lo decide el CÓDIGO, no el modelo.
 *
 * El modelo solo aporta la INTENCIÓN («el cliente quiere confirmar / mover»). El instante a reservar sale de
 * aquí, de lo que el cliente escribió y de los horarios que el sistema le ofreció. Así el modelo no puede
 * reservar uno distinto al que el cliente pidió, ni reservar sin que haya elegido.
 *
 * Módulo puro (sin BD ni red): lo usa el pipeline y las pruebas.
 */

type ChoiceOffer = { startUtc: string; label: string; professionalId?: string | null };
type ChoicePerson = { id: string; name: string };

type ClientChoice =
  | { kind: "chosen"; offer: ChoiceOffer }
  /** Dijo algo que encaja con varios (p. ej. «a las 10» y hay 10:00 jueves y viernes): hay que preguntar. */
  | { kind: "ambiguous"; candidates: ChoiceOffer[] }
  /** No eligió nada concreto (o lo que pidió no está entre los ofrecidos). */
  | { kind: "none" };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const ORDINALS: [RegExp, number][] = [
  [/\b(primer[oa]?|1ro|1ra)\b/, 0],
  [/\b(segund[oa]|2do|2da)\b/, 1],
  [/\b(tercer[oa]?|3ro|3ra)\b/, 2],
];
const LAST = /\bultim[oa]\b/;
/**
 * «El más temprano», «lo más pronto», «cuanto antes»: pide el primero que haya, no uno en concreto. Se exige el
 * artículo («el/lo») o «posible»/«que tengan» para no confundirlo con «uno más temprano que ese» (que pide OTRO
 * horario, no elegir entre los ofrecidos).
 */
const EARLIEST =
  /\b(?:el|lo|la) (?:(?:hora|horario|cita|espacio|hueco|opcion) )?mas (?:temprano|temprana|pronto)\b(?! que (?:las?|el|ese|esa|eso))|\bmas (?:temprano|temprana|pronto) (?:posible|que (?:tengas?|tengan|haya|hay|puedas?|puedan))\b|\bcuanto antes\b|\blo antes posible\b|\bel primero que (?:haya|tengas?|tengan|puedas?|puedan)\b/;
/**
 * «La hora más cercana (a las 10)», «lo más próximo»: el horario ofrecido que queda más cerca de la hora que pidió
 * (o el primero, si no dijo ninguna). Se exige «más cercan/próxim» con «el/lo/la» (o «hora/horario…») para no tomar
 * «uno más cercano que ese», que pide OTRO horario.
 */
const NEAREST =
  /\b(?:el|lo|la) (?:(?:hora|horario|cita|espacio|hueco|opcion) )?mas (?:cercan[oa]|proxim[oa])\b(?! que (?:las?|el|ese|esa|eso))|\bmas (?:cercan[oa]|proxim[oa]) (?:posible|a (?:las?|esa|la) )/;

/** Horas (24 h) en HH:MM a las que puede referirse «a las 10», «10 am», «3 pm», «15:30». */
export function timeTargets(text: string): Set<string> | null {
  const want = parseRequestedTime(text);
  if (!want) return null;
  const hours = new Set<number>();
  if (want.period === "pm") hours.add(want.hour < 12 ? want.hour + 12 : want.hour);
  else if (want.period === "am") hours.add(want.hour === 12 ? 0 : want.hour);
  else if (want.hour >= 13 || want.hour === 0) hours.add(want.hour);
  else {
    hours.add(want.hour);
    if (want.hour < 12) hours.add(want.hour + 12);
  }
  const mm = String(want.minute).padStart(2, "0");
  return new Set([...hours].map((h) => `${String(h).padStart(2, "0")}:${mm}`));
}

export function resolveClientChoice(input: {
  /** Lo último que escribió el cliente, del más nuevo al más viejo (basta con 2). */
  texts: string[];
  offers: ChoiceOffer[];
  timezone: string;
  /** HOY en la zona del negocio (YYYY-MM-DD), para entender «mañana» o «el viernes». */
  todayISO: string;
  people: ChoicePerson[];
}): ClientChoice {
  const { offers } = input;
  if (offers.length === 0) return { kind: "none" };
  // Una sola opción vigente: lo que conteste el cliente es sobre esa.
  if (offers.length === 1) return { kind: "chosen", offer: offers[0]! };

  let candidates = [...offers].sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
  let selector = false;

  // Día: ESTRECHA pero no basta como elección («para mañana» no es escoger un horario).
  for (const raw of input.texts) {
    const day = parseRequestedDay(raw, input.todayISO);
    if (!day) continue;
    const sameDay = candidates.filter((o) => dayIsoInTz(new Date(o.startUtc), input.timezone) === day);
    // Nombró un día en el que NO se ofreció nada («el sábado», «el 25 de diciembre»): no es elegir de esta lista (antes
    // se tomaba la misma hora de OTRO día y se agendaba el día equivocado). Se consulta ese día aparte.
    if (sameDay.length === 0) return { kind: "none" };
    candidates = sameDay;
    break;
  }

  // Persona: «con Marta». Solo si de verdad hay ofertas de esa persona.
  for (const raw of input.texts) {
    const text = norm(raw);
    // Nombre completo primero (dos «Juan» se distinguen por el apellido); si no, el nombre de pila si es único.
    const full = input.people.filter((p) => norm(p.name).length >= 5 && text.includes(norm(p.name)));
    const named =
      full.length > 0
        ? full
        : input.people.filter((p) => {
            const first = norm(p.name).split(/\s+/)[0] ?? "";
            return first.length >= 3 && new RegExp(`\\b${first}\\b`).test(text);
          });
    if (named.length !== 1) continue;
    const mine = candidates.filter((o) => o.professionalId === named[0]!.id);
    if (mine.length > 0) {
      candidates = mine;
      selector = true;
    }
    break;
  }

  // Hora: «a las 10», «3 pm». Si pide una hora que no está ofrecida, no hay elección; con «la más cercana» se toma
  // el horario ofrecido que queda más cerca de la hora que dijo.
  const wantsNearest = input.texts.some((raw) => NEAREST.test(norm(raw)));
  for (const raw of input.texts) {
    const targets = timeTargets(raw);
    if (!targets) continue;
    selector = true;
    if (wantsNearest && candidates.length > 0) {
      const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
      const wanted = [...targets].map(minutesOf);
      const gap = (o: ChoiceOffer) => Math.min(...wanted.map((w) => Math.abs(minutesOf(localHHMM(o.startUtc, input.timezone)) - w)));
      candidates = [[...candidates].sort((a, b) => gap(a) - gap(b) || Date.parse(a.startUtc) - Date.parse(b.startUtc))[0]!];
    } else {
      candidates = candidates.filter((o) => targets.has(localHHMM(o.startUtc, input.timezone)));
    }
    break;
  }

  // Posición: «el primero», «el último», «el más temprano» (los candidatos ya van de menor a mayor fecha).
  for (const raw of input.texts) {
    const text = norm(raw);
    if ((EARLIEST.test(text) || NEAREST.test(text)) && candidates.length > 0) {
      selector = true;
      candidates = [candidates[0]!];
      break;
    }
    if (LAST.test(text) && candidates.length > 0) {
      selector = true;
      candidates = [candidates[candidates.length - 1]!];
      break;
    }
    const ord = ORDINALS.find(([re]) => re.test(text));
    if (ord) {
      selector = true;
      candidates = candidates[ord[1]] ? [candidates[ord[1]]!] : [];
      break;
    }
  }

  if (!selector || candidates.length === 0) return { kind: "none" };
  if (candidates.length === 1) return { kind: "chosen", offer: candidates[0]! };
  return { kind: "ambiguous", candidates };
}

/**
 * Como `resolveClientChoice`, pero SOLO cuando el mensaje elige de verdad: dice una hora, un lugar de la lista
 * («el primero», «el último») o «el más temprano». Con una sola oferta vigente `resolveClientChoice` toma cualquier
 * mensaje como un «sí»; aquí no: un «gracias» o una pregunta no agendan nada, y una hora distinta a la ofrecida
 * («a las 6» con solo las 5 disponible) tampoco.
 *
 * Es lo que permite que el CÓDIGO agende cuando el cliente contesta la lista, sin esperar a que el modelo elija bien.
 */
export function resolveExplicitChoice(input: {
  text: string;
  offers: ChoiceOffer[];
  timezone: string;
  todayISO: string;
  people: ChoicePerson[];
}): ClientChoice {
  const { text, offers } = input;
  if (offers.length === 0 || !text.trim()) return { kind: "none" };
  // Una pregunta («¿tienen a las 5?») no es una elección: la contesta el turno normal.
  if (/[?¿]/.test(text)) return { kind: "none" };
  const t = norm(text);
  const targets = timeTargets(text);
  const positional = EARLIEST.test(t) || NEAREST.test(t) || LAST.test(t) || ORDINALS.some(([re]) => re.test(t));
  if (!targets && !positional) return { kind: "none" };
  if (targets && !positional) {
    // La hora dicha tiene que existir entre las ofrecidas (con una sola, esa; con varias, lo resuelve la selección).
    if (!offers.some((o) => targets.has(localHHMM(o.startUtc, input.timezone)))) return { kind: "none" };
  }
  return resolveClientChoice({
    texts: [text],
    offers,
    timezone: input.timezone,
    todayISO: input.todayISO,
    people: input.people,
  });
}

/**
 * De todos los horarios reservables, los de los PRIMEROS `shownDays` días: los que la lista le enseñó al cliente. El
 * catálogo reservable llega a semanas; «10 está bien» habla de lo que vio, no de cada día en que hay un 10:00.
 * `offers` va ordenado de menor a mayor fecha. Sin días enseñados, devuelve todo.
 */
export function restrictToShownDays<T extends { startUtc: string }>(offers: T[], shownDays: number, timezone: string): T[] {
  if (shownDays <= 0) return offers;
  const dayOf = (o: T) => dayIsoInTz(new Date(o.startUtc), timezone);
  const days = [...new Set(offers.map(dayOf))].slice(0, shownDays);
  return offers.filter((o) => days.includes(dayOf(o)));
}

/** Lo que se contesta a una cortesía suelta mientras el cliente aún no elige uno de los horarios ofrecidos. */
export const WAITING_FOR_CHOICE_TEXT =
  "¡Con gusto! 😊 Cuando quieras, dime cuál de los horarios te acomoda y te lo dejo agendado.";

/**
 * Un «gracias» / «ok» / «perfecto» suelto con VARIOS horarios ofrecidos no elige ninguno: no hay que volver a pegar la
 * lista (el cliente la acaba de ver), solo esperar su elección. Con UN solo horario vigente «ok» sí es aceptarlo
 * (lo resuelve `resolveClientChoice`), por eso aquí se exigen al menos dos.
 */
export function isWaitingCourtesy(text: string | null | undefined, offersCount: number): boolean {
  return offersCount > 1 && isCourtesyOnly(text ?? "");
}

/**
 * ¿El cliente pidió una hora que NO aparece entre los horarios que se le van a enseñar ese día? Sirve para decírselo
 * («esa hora no está disponible») en vez de enseñar otras horas sin explicar. Sin hora pedida, o con la hora entre las
 * ofrecidas, es false. `shown` son los horarios que se enseñan (día en YYYY-MM-DD y hora en HH:MM).
 */
export function requestedTimeIsMissing(input: {
  /** Lo último que escribió el cliente. */
  text: string | null | undefined;
  shown: { dayIso: string; time: string }[];
  /** Día al que se refiere (el pedido, o el primero que se enseña). */
  dayIso: string | null | undefined;
}): boolean {
  if (!input.text || /[?¿]/.test(input.text) || !input.dayIso) return false;
  const targets = timeTargets(input.text);
  if (!targets) return false;
  const that = input.shown.filter((s) => s.dayIso === input.dayIso);
  if (that.length === 0) return false;
  return !that.some((s) => targets.has(s.time));
}

/**
 * ¿El mensaje YA pide dejar la cita firme («confírmala», «agéndala», «resérvala»)? Con una hora dicha y disponible, el
 * código la agenda sin volver a enseñar la lista. «Quiero agendar…» solo NO cuenta: eso pide ver horarios, no cerrarla.
 */
export function wantsConfirmNow(text: string | null | undefined): boolean {
  if (!text || /[?¿]/.test(text)) return false;
  return /\b(confirm\w*|agendal[ao]s?|reserval[ao]s?|apartal[ao]s?)\b/.test(norm(text));
}

/**
 * «Cancela mi cita» dicho de forma EXPLÍCITA (verbo cancelar/anular + cita, reserva, turno u hora). Más estrecho que
 * `wantsToCancel`: no incluye «ya no me interesa» ni «dar de baja», que pueden ser pedir no recibir mensajes.
 */
export function asksToCancelBooking(text: string | null | undefined): boolean {
  if (!text || /[?¿]/.test(text)) return false;
  return /\b(cancel\w*|anul\w*)\b.{0,30}\b(cita|reserva|reservacion|turno|hora)\b/.test(norm(text));
}

/**
 * ¿El cliente está pidiendo cancelar su cita? Cancelar es irreversible: el modelo no puede hacerlo por
 * su cuenta sin que el cliente lo haya dicho (o confirmado) en sus últimos mensajes.
 */
export function wantsToCancel(texts: string[]): boolean {
  return texts.some((raw) =>
    /\b(cancel\w*|anul\w*|ya no (voy|podre|puedo|quiero|me interesa)|no (voy a|podre|puedo) (ir|asistir|llegar)|no asistire|dar de baja)\b/.test(
      norm(raw)
    )
  );
}
