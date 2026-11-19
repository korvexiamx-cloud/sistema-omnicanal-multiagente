/**
 * «Quiero una cita»: la intención de agendar la reconoce el CÓDIGO, sin modelo.
 *
 * Cuando el cliente pide claramente agendar (y no hay nada a medias), el sistema consulta la agenda real y le muestra
 * horarios —o le pregunta con la lista real qué servicio/persona/lugar—. El modelo ya no decide el `service`, el
 * `professional` ni el `day` que pasa a `offer_slots`, que es donde más se equivocaba.
 *
 * Muy conservador a propósito: solo un mensaje corto y claro. Si mezcla otra cosa (precio, queja, cancelar, dolor…) o
 * no es evidente, devuelve false y sigue el turno normal con el modelo.
 *
 * Módulo puro (sin BD ni red): lo usa el pipeline y las pruebas.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Palabras que indican que el cliente quiere otra cosa a la vez: ahí decide el turno normal. */
const MIXED =
  /\b(cuanto|precio|costo|costos|cuesta|cuestan|pagar|pago|tarjeta|factura|cancel\w*|reagend\w*|reprogram\w*|mover|cambiar|urgente|urgencia|dolor|queja|reclamo|molest\w*|enojad\w*|reembols\w*|devol\w*|devuelv\w*|cobraron|cobro|gerente|encargad\w*|supervis\w*|duda|dudas|informacion|incluye|requisitos|garantia|atencion|abren|cierran|abierto|abiertos|ubicacion|direccion)\b/;

/** Un momento del calendario, ya sin acentos: «hoy», «mañana», «el viernes», «esta semana», «a las 5»… */
const WHEN =
  "\\b(?:hoy|manana|pasado\\s+manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|semana|fin\\s+de\\s+semana|esta\\s+(?:tarde|noche|manana)|en\\s+la\\s+(?:tarde|manana|noche)|proxim[oa]s?|\\d{1,2})\\b";

const INTENT = [
  // «quiero / quisiera / necesito / me gustaría … agendar / una cita / reservar / apartar»
  /\b(quiero|quisiera|quisieramos|queremos|necesito|necesitamos|ocupo|me gustaria|nos gustaria|busco|deseo)\b.{0,30}\b(agendar|agendarme|una cita|cita|reservar|reservacion|reserva|apartar|apartarme|un turno|turno)\b/,
  // «puedo / podría / se puede agendar…»
  /\b(puedo|podria|podemos|podriamos|se puede|es posible)\b.{0,20}\b(agendar|sacar|hacer|programar|reservar|apartar)\b/,
  // «agéndame / agendame / resérvame»
  /\b(agendame|agendenme|reservame|apartame|programame)\b/,
  // «tienen citas / horarios …». «Horario de entrega / atención» NO: es información, no agendar.
  /\b(tienen|tienes|tiene|hay|tendran|manejan)\b.{0,15}\b(citas?|horarios?)\b(?!\s+de\s+(entrega|envio|atencion|apertura|servicio|trabajo))/,
  // «tienen espacio / lugar / disponibilidad» solo cuenta si habla de CUÁNDO («mañana», «el viernes», «esta semana») o
  // si ahí termina el mensaje. «¿Tienen disponible el sedán?», «¿hay espacio en la bodega?», «¿tienen lugar para
  // estacionar?» preguntan por un producto o un lugar físico: no son pedir cita, sea cual sea el giro.
  new RegExp(`\\b(tienen|tienes|tiene|hay|tendran|manejan)\\b.{0,15}\\b(espacio|lugar|disponibilidad|disponible|disponibles)\\b.{0,25}${WHEN}`),
  /\b(tienen|tienes|tiene|hay|tendran|manejan)\b.{0,15}\b(espacio|lugar|disponibilidad)\s*$/,
  // «¿me pueden atender el viernes?» / «¿cuándo me pueden atender?»
  new RegExp(`\\b(me|nos)\\s+(pueden|puedes|podrian|podrias|pudieran)\\s+atender\\b.{0,25}${WHEN}`),
  /\bcuando\b.{0,20}\b(pueden|puedes|podrian|podrias)\b.{0,12}\batender/,
  // «¿me das cita para hoy?» / «dame un turno»
  /\b(me\s+das|me\s+dan|dame|denme|me\s+agendas|me\s+agendan|me\s+consigues|me\s+consiguen)\b.{0,12}\b(cita|turno)\b/,
  // «una cita para …» / «cita para mañana»
  /^(hola\s+)?(buen[oa]s?\s+\w+\s+)?(una\s+)?cita\b/,
];

/**
 * «Apartar» es ambiguo: «apartar un horario / una cita» es agendar, pero «apartar la casa / el auto / el producto» es
 * reservar el ARTÍCULO (un cierre de venta que atiende una persona). Solo cuenta como agendar si habla de cita,
 * horario, visita, lugar…; si no, se quita antes de buscar la intención.
 */
const BOOKING_NOUN = /\b(cita|citas|horario|horarios|visita|turno|lugar|espacio|fecha|hora|mesa|salon|sala|consulta)\b/;
function withoutItemReservation(t: string): string {
  return t.replace(/\b(apartar\w*|apartame|apartenme|aparte)\b(.{0,30})/g, (all, verb: string, rest: string) =>
    BOOKING_NOUN.test(rest) ? all : ` ${rest}`
  );
}

/**
 * ¿El cliente se arrepiente o ya no quiere seguir («cancela todo», «ya cambié de opinión», «mejor no», «olvídalo»)?
 * Con un menú pendiente NO se le repite el menú: decide el modelo (que le contesta con naturalidad). «Cancela» sin cita
 * activa no es pedir otra cita.
 */
export function declinesBooking(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = norm(text);
  return /\b(?:cancel\w*|ya no(?: quiero| me interesa| gracias)?|olvidalo|olvida eso|cambie de opinion|mejor no|no gracias|no quiero (?:agendar|cita|nada)|dejalo asi)\b/.test(t);
}

/**
 * Con horarios YA ofrecidos, ¿el cliente pide OTROS («pásame horarios para el sábado», «¿hay espacio el lunes?», «otro día»)?
 * Entonces el código los re-ofrece (reemplazan a los anteriores) en vez de dejar el turno al modelo. Elegir uno de los
 * ofrecidos («el de las 10», «el segundo») NO entra aquí. Sin vocabulario de ningún giro.
 */
export function asksForOtherSlots(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = norm(text);
  if (/\b(?:otros?|mas)\s+(?:horarios?|dias?|fechas?)\b|\botro\s+dia\b/.test(t)) return true;
  const asksSlots = /\b(?:horarios?|disponibilidad|espacios?|lugar)\b/.test(t);
  const hasDay = /\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|hoy|manana|pasado manana|esta semana|proxima semana|la semana que viene|\d{1,2} de [a-z]+)\b/.test(t);
  return asksSlots && hasDay;
}

export function wantsToSchedule(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = withoutItemReservation(norm(text));
  if (!t || t.length > 140) return false;
  if (MIXED.test(t)) return false;
  return INTENT.some((re) => re.test(t));
}

/** Texto que acompaña la ficha cuando el cliente solo preguntó el precio (la ficha completa la agrega el sistema). */
export const PRICE_CARD_LEAD =
  "¡Con gusto! 😊 Aquí tienes la información. ¿Quieres que te muestre los horarios disponibles para agendar?";

/** La misma frase para un artículo que no se agenda (un producto): no ofrece horarios. */
export const PRICE_CARD_LEAD_PLAIN = "¡Con gusto! 😊 Aquí tienes la información. Cuéntame qué buscas y te ayudo a elegir.";

/**
 * ¿Tiene sentido ofrecer horarios junto a la ficha de este artículo? Si el negocio marcó algunos artículos como «se agenda
 * con cita» (cada uno genera su servicio de agenda), solo esos los ofrecen: una chamarra no. Sin ninguno marcado (la agenda
 * se configuró a mano) todo sigue como siempre. Neutral: no sabe qué vende el negocio.
 */
export function offersBooking(itemId: string, linkedItemIds: readonly string[]): boolean {
  return linkedItemIds.length === 0 || linkedItemIds.includes(itemId);
}

/**
 * ¿El mensaje pide agendar de forma explícita («quiero una cita», «¿tienen espacio mañana?»)? A diferencia de
 * `wantsToSchedule`, no se descarta por mezclar otra cosa (precio, dolor…): sirve para saber si, además de preguntar
 * el precio, el cliente YA pidió horarios.
 */
export function hasScheduleIntent(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = withoutItemReservation(norm(text));
  return INTENT.some((re) => re.test(t));
}

/**
 * Qué nombre de la lista nombra el cliente en su mensaje: el nombre completo, o el primer nombre / la primera palabra
 * (≥ 4 letras) si solo uno lo comparte. null si no nombra ninguno o si es ambiguo.
 */
export function mentionedName(names: string[], text: string | null | undefined, opts?: { typos?: boolean }): string | null {
  if (!text) return null;
  const t = ` ${norm(text)} `;
  const full = names.filter((n) => norm(n).length >= 3 && t.includes(` ${norm(n)} `));
  if (full.length === 1) return full[0]!;
  if (full.length > 1) {
    // Gana el más específico (el más largo) si contiene a los demás.
    const longest = [...full].sort((a, b) => norm(b).length - norm(a).length)[0]!;
    return full.every((n) => norm(longest).includes(norm(n))) ? longest : null;
  }
  const first = names.filter((n) => {
    const w = norm(n).split(" ")[0] ?? "";
    return w.length >= 4 && t.includes(` ${w} `);
  });
  if (first.length === 1) return first[0]!;
  return first.length === 0 && opts?.typos ? nameByTypo(names, text) : null;
}

/** ¿Difieren en a lo más UNA errata (una letra cambiada, de más, de menos, o dos intercambiadas)? «limpiesa» ↔ «limpieza». */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

/**
 * Tolera UNA errata en la primera palabra (≥ 5 letras) del nombre: «kiero una limpiesa» reconoce «Limpieza dental». Solo
 * cuando exactamente UN nombre coincide: si dos empiezan con la misma palabra es ambiguo y no se elige ninguno.
 */
function nameByTypo(names: string[], text: string): string | null {
  const words = [...new Set(norm(text).split(" ").filter((w) => w.length >= 5))];
  const hits = names.filter((n) => {
    const first = norm(n).split(" ")[0] ?? "";
    return first.length >= 5 && words.some((w) => withinOneEdit(w, first));
  });
  return hits.length === 1 ? hits[0]! : null;
}

/** Encabezados de las preguntas que el motor de agenda le hace al cliente (una sola fuente: las usa `offerSlots`). */
export const ASK_SERVICE = "¿Qué servicio te gustaría agendar?";
export const ASK_LOCATION = "¿Qué lugar te gustaría reservar?";
export const ASK_PROFESSIONAL = "¿Con quién te gustaría? Atienden:";

/**
 * Con UN solo servicio activo no hay nada que preguntar: es ese (igual que con un único lugar reservable).
 * Antes el motor repetía «¿Qué servicio te gustaría agendar?» con una lista de un elemento y el cliente se quedaba
 * sin ver horarios.
 */
export function soleService<T>(services: readonly T[]): T | null {
  return services.length === 1 ? services[0]! : null;
}

type PendingAgendaQuestion = "service" | "location" | "professional";

/** ¿Lo último que escribió el sistema era una de esas preguntas? Entonces la respuesta del cliente es sobre ella. */
export function pendingAgendaQuestion(lastOutboundText: string | null | undefined): PendingAgendaQuestion | null {
  const t = (lastOutboundText ?? "").trimStart();
  if (t.startsWith(ASK_SERVICE)) return "service";
  if (t.startsWith(ASK_LOCATION)) return "location";
  if (t.startsWith(ASK_PROFESSIONAL)) return "professional";
  return null;
}

/** Las opciones que mostró un menú del motor («➡️ Corte de cabello (30 min)»), en el orden en que salieron. */
export function menuLines(outboundText: string | null | undefined): string[] {
  return (outboundText ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("➡️"))
    .map((l) => l.replace(/^➡️\s*/, ""));
}

const ORDINAL_WORDS: Record<string, number> = {
  primero: 1, primera: 1, primer: 1, uno: 1, una: 1,
  segundo: 2, segunda: 2, dos: 2,
  tercero: 3, tercera: 3, tercer: 3, tres: 3,
  cuarto: 4, cuarta: 4, cuatro: 4,
  quinto: 5, quinta: 5, cinco: 5,
  sexto: 6, sexta: 6, seis: 6,
};

/**
 * «El primero», «1», «la segunda», «opción 3», «el último»: el cliente contestó un menú por su POSICIÓN. Devuelve el
 * índice (desde 0) o null. Conservador: solo si el mensaje es ESO y nada más (con, a lo mucho, «quiero», «me quedo
 * con», «por favor»…), y la posición existe en el menú. Neutral: no sabe de qué trata la lista.
 */
export function ordinalChoice(text: string | null | undefined, count: number): number | null {
  if (!text || count < 1) return null;
  const t = norm(text);
  if (!t || t.length > 40) return null;
  const m = t.match(
    /^(?:(?:quiero|prefiero|dame|me quedo con|vamos con|elijo|la de|el de)\s+)?(?:(?:el|la|esa|ese|opcion|numero|num|no)\s+)*(primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa]|sext[oa]|ultim[oa]|\d{1,2}|uno|una|dos|tres|cuatro|cinco|seis)(?:\s+(?:opcion|por favor|porfa|gracias))?$/
  );
  if (!m) return null;
  const w = m[1]!;
  const n = w.startsWith("ultim") ? count : /^\d+$/.test(w) ? Number(w) : ORDINAL_WORDS[w];
  return n && n >= 1 && n <= count ? n - 1 : null;
}

/** El nombre de la lista que encabeza una línea del menú («Corte de cabello (30 min)» → «Corte de cabello»); el más largo gana. */
export function optionNamed(line: string, names: readonly string[]): string | null {
  const l = norm(line);
  let best: string | null = null;
  for (const n of names) {
    const nn = norm(n);
    if (nn && (l === nn || l.startsWith(`${nn} `)) && (!best || nn.length > norm(best).length)) best = n;
  }
  return best;
}

/**
 * El servicio que el sistema acaba de recomendarle («Servicio de frenos» en la ficha) cuando el cliente dice
 * «sí quiero agendar» sin repetir el nombre: se toma de los últimos mensajes ENVIADOS (del más nuevo al más viejo),
 * saltando las preguntas del motor de agenda (esas listan todos los servicios). null si no hay uno claro.
 */
export function recommendedFromOutbound(names: string[], outboundNewestFirst: string[]): string | null {
  for (const t of outboundNewestFirst.slice(0, 3)) {
    if (pendingAgendaQuestion(t)) continue;
    const hit = mentionedName(names, t) ?? bestNameByWords(names, t);
    if (hit) return hit;
  }
  return null;
}

/**
 * El nombre cuyas palabras (≥ 4 letras) aparecen en el texto en mayor proporción: «el servicio de frenos» reconoce
 * «Servicio de frenos (balatas)» aunque el texto también diga «cambio de balatas». Pide al menos 60% de las palabras
 * del nombre y que gane con claridad; si dos empatan, null.
 */
function bestNameByWords(names: string[], text: string): string | null {
  const words = new Set(norm(text).split(" "));
  let best: { name: string; score: number } | null = null;
  let tie = false;
  for (const name of names) {
    const tokens = norm(name).split(" ").filter((w) => w.length >= 4);
    if (tokens.length === 0) continue;
    const score = tokens.filter((w) => words.has(w)).length / tokens.length;
    if (score < 0.6) continue;
    if (!best || score > best.score) {
      best = { name, score };
      tie = false;
    } else if (score === best.score) tie = true;
  }
  return best && !tie ? best.name : null;
}

/**
 * TODOS los nombres de la lista que el mensaje nombra completos (con o sin lo que va entre paréntesis: «Ortodoncia
 * (brackets)» se reconoce como «ortodoncia»). Sirve para notar que el cliente pidió DOS servicios en una visita.
 */
export function mentionedAll(names: string[], text: string | null | undefined): string[] {
  if (!text) return [];
  const t = ` ${norm(text)} `;
  const bareOf = (n: string) => norm(n.replace(/\([^)]*\)/g, " "));
  // Sin paréntesis solo vale si ese nombre corto es ÚNICO: con «Extracción (adulto)», «Extracción (cirugía)»… el corto
  // «extracción» es de todos y no identifica a ninguno (el cliente que dice «extracción de tercer molar» pide UNO).
  const bareCount = new Map<string, number>();
  for (const n of names) bareCount.set(bareOf(n), (bareCount.get(bareOf(n)) ?? 0) + 1);
  // Con qué texto coincidió cada nombre (el completo, o el corto sin paréntesis si es único).
  const matched = new Map<string, string>();
  for (const n of names) {
    const full = norm(n);
    const bare = bareOf(n);
    if (full.length >= 4 && t.includes(` ${full} `)) matched.set(n, full);
    else if (bare.length >= 4 && bareCount.get(bare) === 1 && t.includes(` ${bare} `)) matched.set(n, bare);
  }
  const hits = [...matched.keys()];
  // «Limpieza» dentro de «Limpieza profunda» (o «ortodoncia» dentro de «consulta de ortodoncia»): gana el más
  // específico, no cuentan como dos.
  return hits.filter((n) => !hits.some((o) => o !== n && norm(o).includes(matched.get(n)!)));
}

/**
 * ¿El mensaje nombra un servicio DISTINTO al de los horarios ofrecidos? Entonces una hora suelta («…mañana a las 10») no
 * es elegir de esa lista: pide otro servicio (antes se agendaba el servicio equivocado).
 */
export function namesAnotherService(names: string[], text: string | null | undefined, offeredName: string | null | undefined): boolean {
  const hits = mentionedAll(names, text);
  if (hits.length === 0) return false;
  return !offeredName || !hits.some((h) => norm(h) === norm(offeredName));
}

/** El primer nombre de la lista que aparezca en los mensajes, del más reciente al más viejo. */
export function mentionedInTexts(names: string[], textsNewestFirst: string[], opts?: { typos?: boolean }): string | null {
  for (const t of textsNewestFirst) {
    const hit = mentionedName(names, t, opts);
    if (hit) return hit;
  }
  return null;
}
