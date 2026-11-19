import { z } from "zod";

/**
 * Macros y Flujos: la parte PURA (sin base de datos ni red), compartida por el servidor y la pantalla.
 *
 * - Un PASO es una acción (mandar un texto, una ficha del Catálogo, etiquetar, mover de etapa…), una espera o una
 *   guardia («seguir solo si…»).
 * - Una CONDICIÓN es una pregunta sobre el contacto o el mensaje; todas las de una lista deben cumplirse.
 * - Un DISPARADOR dice cuándo arranca un flujo. Una macro no tiene: la lanza una persona.
 *
 * Los borradores se guardan aunque estén incompletos (un id vacío, un texto sin escribir); `flowIssues` dice qué
 * falta y un flujo incompleto NO se puede encender.
 */

const MAX_STEPS = 20;
const MAX_WAIT_MINUTES = 60 * 24 * 30;

const ref = z.string().trim().max(80);
const stepId = z.string().max(40).optional();

export const CHANNELS = ["whatsapp", "instagram", "messenger", "telegram", "email", "webchat"] as const;
export const PRIORITIES = ["baja", "media", "alta", "urgente"] as const;

/* ------------------------------ condiciones ------------------------------ */

const not = z.boolean().optional();

const conditionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text_contains"), words: z.array(z.string().trim().max(60)).max(20), not }),
  z.object({ type: z.literal("channel_is"), channels: z.array(z.enum(CHANNELS)).max(5), not }),
  z.object({ type: z.literal("first_message"), not }),
  z.object({ type: z.literal("stage_is"), stageIds: z.array(ref).max(20), not }),
  z.object({ type: z.literal("has_tag"), tagId: ref, not }),
  z.object({ type: z.literal("ai_enabled"), not }),
  z.object({ type: z.literal("assigned"), not }),
  z.object({
    type: z.literal("schedule"),
    /** 0 = domingo … 6 = sábado. */
    days: z.array(z.number().int().min(0).max(6)).max(7),
    from: z.string().regex(/^\d{2}:\d{2}$/),
    to: z.string().regex(/^\d{2}:\d{2}$/),
    not,
  }),
  /** El cliente escribió DESPUÉS de que arrancó esta corrida (para «esperar y, si no contestó, insistir»). */
  z.object({ type: z.literal("customer_replied"), not }),
]);
export type FlowCondition = z.infer<typeof conditionSchema>;

/* -------------------------------- pasos --------------------------------- */

const actionStepSchema = z.discriminatedUnion("type", [
  z.object({ id: stepId, type: z.literal("send_text"), text: z.string().max(1000) }),
  z.object({ id: stepId, type: z.literal("send_catalog"), itemId: ref, note: z.string().max(500).optional() }),
  z.object({ id: stepId, type: z.literal("send_location"), locationId: ref }),
  z.object({ id: stepId, type: z.literal("send_profile"), userId: ref }),
  z.object({ id: stepId, type: z.literal("add_tag"), tagId: ref }),
  z.object({ id: stepId, type: z.literal("remove_tag"), tagId: ref }),
  z.object({ id: stepId, type: z.literal("move_stage"), stageId: ref }),
  /** `userId` vacío = dejar sin asignar. */
  z.object({ id: stepId, type: z.literal("assign"), userId: ref }),
  z.object({
    id: stepId,
    type: z.literal("create_task"),
    title: z.string().max(200),
    dueInHours: z.number().int().min(0).max(24 * 90).optional(),
    priority: z.enum(PRIORITIES),
    /** Un miembro, `conversation` (quien tiene el chat) o vacío (sin asignar). */
    assignTo: ref.optional(),
  }),
  z.object({ id: stepId, type: z.literal("set_ai"), enabled: z.boolean() }),
  z.object({ id: stepId, type: z.literal("notify_owner"), text: z.string().max(500) }),
  z.object({ id: stepId, type: z.literal("wait"), minutes: z.number().int().min(1).max(MAX_WAIT_MINUTES) }),
  z.object({ id: stepId, type: z.literal("only_if"), conditions: z.array(conditionSchema).max(8) }),
]);
export type ActionStep = z.infer<typeof actionStepSchema>;

/** «Si… / Si no…»: hace una cosa cuando se cumplen las condiciones y otra cuando no (la segunda puede quedar vacía). */
export type BranchStep = {
  id?: string;
  type: "branch";
  conditions: FlowCondition[];
  then: FlowStep[];
  else: FlowStep[];
};
export type FlowStep = ActionStep | BranchStep;
export type FlowStepType = FlowStep["type"];

/** Cuántas ramas se pueden anidar y cuántos pasos cuenta un flujo en total (ramas incluidas). */
export const MAX_DEPTH = 3;
export const MAX_TOTAL_STEPS = 40;

const branchStepSchema: z.ZodType<BranchStep> = z.lazy(() =>
  z.object({
    id: stepId,
    type: z.literal("branch"),
    conditions: z.array(conditionSchema).max(8),
    then: z.array(stepSchema).max(MAX_STEPS),
    else: z.array(stepSchema).max(MAX_STEPS),
  })
);

export const stepSchema: z.ZodType<FlowStep> = z.union([actionStepSchema, branchStepSchema]);

const stepsSchema = z.array(stepSchema).max(MAX_STEPS);
const conditionsSchema = z.array(conditionSchema).max(10);

/** Cuántos pasos hay en total (los de adentro de las ramas cuentan) y qué tan hondo llega el anidado. */
function stepStats(steps: FlowStep[], depth = 1): { total: number; depth: number } {
  let total = 0;
  let deepest = depth;
  for (const s of steps) {
    total++;
    if (s.type === "branch") {
      const a = stepStats(s.then, depth + 1);
      const b = stepStats(s.else, depth + 1);
      total += a.total + b.total;
      deepest = Math.max(deepest, a.depth, b.depth);
    }
  }
  return { total, depth: deepest };
}

export function stepsLimitError(steps: FlowStep[]): string | null {
  const { total, depth } = stepStats(steps);
  if (total > MAX_TOTAL_STEPS) return `Demasiados pasos: el máximo es ${MAX_TOTAL_STEPS} contando los de las ramas.`;
  if (depth > MAX_DEPTH) return `Demasiadas ramas una dentro de otra: el máximo es ${MAX_DEPTH} niveles.`;
  return null;
}

function containsWait(steps: FlowStep[]): boolean {
  return steps.some((s) => s.type === "wait" || (s.type === "branch" && (containsWait(s.then) || containsWait(s.else))));
}

/** Una macro la lanza una persona ahora mismo: esperar no tiene sentido ahí. */
export function macroStepsError(steps: FlowStep[]): string | null {
  return containsWait(steps) ? "Una macro no puede tener esperas: úsalas en un flujo." : null;
}

/* ------------------------------ programa --------------------------------- */

/**
 * Lo que de verdad ejecuta el motor: la lista de pasos APLANADA. Una rama se vuelve «si no se cumple, salta a X» y
 * «al terminar la rama del sí, salta al final». Así una espera dentro de una rama se retoma con un simple número de
 * paso, igual que en un flujo lineal, y cada corrida guarda su propio programa (editar el flujo no la desordena).
 */
export type Instruction =
  | ActionStep
  | { type: "if"; conditions: FlowCondition[]; elseTo: number }
  | { type: "goto"; to: number };

export function compileSteps(steps: FlowStep[]): Instruction[] {
  const out: Instruction[] = [];
  const emit = (list: FlowStep[]) => {
    for (const s of list) {
      if (s.type !== "branch") {
        out.push(s);
        continue;
      }
      const ifAt = out.length;
      out.push({ type: "if", conditions: s.conditions, elseTo: -1 });
      emit(s.then);
      const gotoAt = out.length;
      out.push({ type: "goto", to: -1 });
      (out[ifAt] as { elseTo: number }).elseTo = out.length;
      emit(s.else);
      (out[gotoAt] as { to: number }).to = out.length;
    }
  };
  emit(steps);
  return out;
}

const instructionSchema = z.union([
  actionStepSchema,
  z.object({ type: z.literal("if"), conditions: z.array(conditionSchema).max(8), elseTo: z.number().int().min(0) }),
  z.object({ type: z.literal("goto"), to: z.number().int().min(0) }),
]);

/** Un programa guardado en una corrida; los de antes (solo pasos lineales) son un programa válido tal cual. */
export function parseProgram(raw: unknown): Instruction[] {
  if (!Array.isArray(raw)) return [];
  const out: Instruction[] = [];
  for (const item of raw) {
    const r = instructionSchema.safeParse(item);
    if (r.success) out.push(r.data as Instruction);
  }
  return out;
}

/**
 * Recorre un programa con una función que dice si cada condición se cumple y devuelve las acciones que ejecutaría,
 * en orden. Es lo mismo que hace el motor (menos la base de datos): sirve para probar y para explicar.
 */
export function walkProgram(program: Instruction[], holds: (c: FlowCondition[]) => boolean): ActionStep[] {
  const out: ActionStep[] = [];
  let pc = 0;
  let guard = 0;
  while (pc < program.length && guard++ < 10_000) {
    const ins = program[pc] as Instruction;
    if (ins.type === "if") pc = holds(ins.conditions) ? pc + 1 : ins.elseTo;
    else if (ins.type === "goto") pc = ins.to;
    else if (ins.type === "only_if") {
      if (!holds(ins.conditions)) break;
      pc++;
    } else {
      out.push(ins);
      pc++;
    }
  }
  return out;
}

/* ------------------------------ disparadores ----------------------------- */

const triggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message_received") }),
  z.object({ type: z.literal("contact_created") }),
  /** `stageId` vacío = cualquier cambio de etapa. */
  z.object({ type: z.literal("stage_changed"), stageId: ref.optional() }),
  z.object({ type: z.literal("booking_created") }),
  z.object({ type: z.literal("handoff") }),
  /** El negocio escribió y el cliente no contestó en `hours` horas. */
  z.object({ type: z.literal("no_reply"), hours: z.number().int().min(1).max(720) }),
]);
export type FlowTrigger = z.infer<typeof triggerSchema>;
export type FlowTriggerType = FlowTrigger["type"];

/** Evento interno (el mismo del webhook) que arranca cada disparador; `no_reply` lo arranca el barrido. */
export const TRIGGER_EVENT: Record<FlowTriggerType, string | null> = {
  message_received: "message.received",
  contact_created: "contact.created",
  stage_changed: "lead.stage_changed",
  booking_created: "booking.created",
  handoff: "conversation.handoff",
  no_reply: null,
};

export const FREQUENCIES = ["always", "once", "hourly", "daily"] as const;
export type FlowFrequency = (typeof FREQUENCIES)[number];

export const flowInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  trigger: triggerSchema,
  conditions: conditionsSchema,
  steps: stepsSchema,
  frequency: z.enum(FREQUENCIES),
});
export type FlowInput = z.infer<typeof flowInputSchema>;

export const macroInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  steps: stepsSchema,
});
export type MacroInput = z.infer<typeof macroInputSchema>;

/* --------------------------- etiquetas para la UI ------------------------- */

export const TRIGGER_LABEL: Record<FlowTriggerType, string> = {
  message_received: "Llega un mensaje de un cliente",
  contact_created: "Llega un contacto nuevo",
  stage_changed: "Un trato cambia de etapa",
  booking_created: "Se agenda una cita",
  handoff: "La IA pasa el chat a una persona",
  no_reply: "El cliente no contesta",
};

export const STEP_LABEL: Record<FlowStepType, string> = {
  send_text: "Mandar un mensaje",
  send_catalog: "Mandar un producto o servicio",
  send_location: "Mandar una ubicación",
  send_profile: "Mandar el perfil de alguien del equipo",
  add_tag: "Poner una etiqueta",
  remove_tag: "Quitar una etiqueta",
  move_stage: "Mover de etapa",
  assign: "Asignar la conversación",
  create_task: "Crear una tarea",
  set_ai: "Encender o apagar la IA en este chat",
  notify_owner: "Avisar al dueño por Telegram",
  wait: "Esperar",
  only_if: "Seguir solo si…",
  branch: "Si… / Si no…",
};

export type StepCategory = "mensaje" | "crm" | "aviso" | "tiempo" | "logica";

export const CATEGORY_LABEL: Record<StepCategory, string> = {
  mensaje: "Hablar con el cliente",
  crm: "Mover cosas en el CRM",
  aviso: "Avisar al equipo",
  tiempo: "Tiempo",
  logica: "Decidir",
};

/** Para el menú de pasos: a qué grupo pertenece cada uno y qué hace, en una línea. */
export const STEP_INFO: Record<FlowStepType, { category: StepCategory; description: string }> = {
  send_text: { category: "mensaje", description: "Le escribe un texto, con su nombre y el de tu negocio." },
  send_catalog: { category: "mensaje", description: "Manda la ficha de un artículo del Catálogo con su foto o video." },
  send_location: { category: "mensaje", description: "Manda un lugar dado de alta, con su mapa." },
  send_profile: { category: "mensaje", description: "Manda la tarjeta de alguien del equipo." },
  add_tag: { category: "crm", description: "Marca al contacto con una etiqueta." },
  remove_tag: { category: "crm", description: "Le quita una etiqueta." },
  move_stage: { category: "crm", description: "Pasa su trato a otra etapa del Pipeline." },
  assign: { category: "crm", description: "Deja el chat a cargo de una persona, o sin dueño." },
  create_task: { category: "crm", description: "Deja una tarea para el equipo, con fecha límite." },
  set_ai: { category: "crm", description: "Enciende o apaga el agente de IA en este chat." },
  notify_owner: { category: "aviso", description: "Te avisa por Telegram." },
  wait: { category: "tiempo", description: "Detiene el flujo un rato y luego sigue." },
  only_if: { category: "logica", description: "Si no se cumple, el flujo termina aquí." },
  branch: { category: "logica", description: "Hace una cosa si se cumple y otra si no." },
};

export const CONDITION_LABEL: Record<FlowCondition["type"], string> = {
  text_contains: "El mensaje dice alguna de estas palabras",
  channel_is: "Llegó por este canal",
  first_message: "Es su primer mensaje",
  stage_is: "Su trato está en la etapa",
  has_tag: "Tiene la etiqueta",
  ai_enabled: "La IA está atendiendo el chat",
  assigned: "El chat tiene una persona asignada",
  schedule: "Es dentro de este horario",
  customer_replied: "El cliente contestó desde que empezó",
};

export const FREQUENCY_LABEL: Record<FlowFrequency, string> = {
  always: "Cada vez que ocurra",
  once: "Una sola vez por contacto",
  hourly: "Máximo una vez por hora por contacto",
  daily: "Máximo una vez al día por contacto",
};

export const VARIABLES: { token: string; label: string }[] = [
  { token: "{nombre}", label: "Nombre del contacto" },
  { token: "{primer_nombre}", label: "Primer nombre" },
  { token: "{negocio}", label: "Nombre de tu negocio" },
  { token: "{asignado}", label: "Quien tiene el chat" },
  { token: "{etapa}", label: "Etapa del trato" },
];

/* ------------------------------- variables ------------------------------- */

export type TemplateVars = {
  nombre: string;
  primer_nombre: string;
  negocio: string;
  asignado: string;
  etapa: string;
};

/**
 * Sustituye `{nombre}`, `{primer_nombre}`… Un valor que falta deja un hueco limpio: «Hola {primer_nombre}!» sin
 * nombre queda «Hola!», nunca «Hola !» ni un `{…}` a la vista del cliente.
 */
export function renderVars(text: string, vars: Partial<TemplateVars>): string {
  const out = text.replace(/\{(nombre|primer_nombre|negocio|asignado|etapa)\}/g, (_, k: keyof TemplateVars) =>
    (vars[k] ?? "").trim()
  );
  return out
    .replace(/[ \t]+([,.;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/* ------------------------------ condiciones ------------------------------ */

export type Facts = {
  /** Texto del mensaje que disparó (o el último del cliente). */
  text: string;
  channel: string;
  /** Cuántos mensajes del cliente lleva la conversación. */
  inboundCount: number;
  stageId: string | null;
  tagIds: string[];
  aiEnabled: boolean;
  assigned: boolean;
  /** El cliente escribió después de que arrancó esta corrida. */
  repliedSinceStart: boolean;
  now: Date;
  timezone: string;
};

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Día de la semana (0 = domingo) y minutos desde medianoche, en la zona horaria del negocio. */
function wallClock(now: Date, timezone: string): { day: number; minutes: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Mexico_City",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { day: Math.max(0, day), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** ¿`now` cae dentro de la franja? Si «hasta» es menor que «desde», la franja cruza la medianoche. */
export function withinSchedule(
  c: { days: number[]; from: string; to: string },
  now: Date,
  timezone: string
): boolean {
  const { day, minutes } = wallClock(now, timezone);
  const from = toMinutes(c.from);
  const to = toMinutes(c.to);
  if (c.days.length > 0 && !c.days.includes(day)) {
    // Una franja que cruza la medianoche sigue «viva» la madrugada del día siguiente.
    if (from > to) {
      const prev = (day + 6) % 7;
      return c.days.includes(prev) && minutes < to;
    }
    return false;
  }
  if (from === to) return true;
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

export function conditionHolds(c: FlowCondition, f: Facts): boolean {
  let r: boolean;
  switch (c.type) {
    case "text_contains": {
      const text = normalizeText(f.text);
      const words = c.words.map(normalizeText).filter(Boolean);
      r = words.length === 0 ? true : words.some((w) => text.includes(w));
      break;
    }
    case "channel_is":
      r = c.channels.length === 0 ? true : c.channels.includes(f.channel as (typeof CHANNELS)[number]);
      break;
    case "first_message":
      r = f.inboundCount <= 1;
      break;
    case "stage_is":
      r = c.stageIds.length === 0 ? true : f.stageId !== null && c.stageIds.includes(f.stageId);
      break;
    case "has_tag":
      r = f.tagIds.includes(c.tagId);
      break;
    case "ai_enabled":
      r = f.aiEnabled;
      break;
    case "assigned":
      r = f.assigned;
      break;
    case "schedule":
      r = withinSchedule(c, f.now, f.timezone);
      break;
    case "customer_replied":
      r = f.repliedSinceStart;
      break;
  }
  return c.not ? !r : r;
}

export function allConditionsHold(list: FlowCondition[], f: Facts): boolean {
  return list.every((c) => conditionHolds(c, f));
}

/* ------------------------------ frecuencia ------------------------------- */

/** ¿Puede correr otra vez para el mismo contacto? `lastRunAt` = la corrida anterior de ESTE flujo con ese contacto. */
export function frequencyAllows(freq: FlowFrequency, lastRunAt: Date | null, now: Date): boolean {
  if (freq === "always" || !lastRunAt) return true;
  if (freq === "once") return false;
  const span = freq === "hourly" ? 60 * 60_000 : 24 * 60 * 60_000;
  return now.getTime() - lastRunAt.getTime() >= span;
}

/* ------------------------------- revisión -------------------------------- */

/** Qué le falta a un borrador para poder encenderse (o lanzarse). Lista vacía = completo. */
export function flowIssues(input: { trigger?: FlowTrigger; conditions: FlowCondition[]; steps: FlowStep[] }): string[] {
  const out: string[] = [];
  if (input.steps.length === 0) out.push("Agrega al menos un paso.");
  const limit = stepsLimitError(input.steps);
  if (limit) out.push(limit);
  stepIssues(input.steps, "", out);
  input.conditions.forEach((c) => conditionIssue(c, "Condición", out));
  return out;
}

function stepIssues(steps: FlowStep[], prefix: string, out: string[]) {
  steps.forEach((s, i) => {
    const where = prefix ? `${prefix} → paso ${i + 1}` : `Paso ${i + 1}`;
    const need = (ok: boolean, what: string) => {
      if (!ok) out.push(`${where}: ${what}`);
    };
    switch (s.type) {
      case "send_text":
        need(s.text.trim().length > 0, "escribe el mensaje.");
        break;
      case "send_catalog":
        need(s.itemId.length > 0, "elige el producto o servicio.");
        break;
      case "send_location":
        need(s.locationId.length > 0, "elige la ubicación.");
        break;
      case "send_profile":
        need(s.userId.length > 0, "elige a la persona.");
        break;
      case "add_tag":
      case "remove_tag":
        need(s.tagId.length > 0, "elige la etiqueta.");
        break;
      case "move_stage":
        need(s.stageId.length > 0, "elige la etapa.");
        break;
      case "create_task":
        need(s.title.trim().length > 0, "escribe el título de la tarea.");
        break;
      case "notify_owner":
        need(s.text.trim().length > 0, "escribe el aviso.");
        break;
      case "only_if":
        need(s.conditions.length > 0, "agrega al menos una condición.");
        break;
      case "branch":
        need(s.conditions.length > 0, "agrega al menos una condición.");
        need(s.then.length + s.else.length > 0, "agrega algo que hacer en alguna de las dos ramas.");
        break;
      default:
        break;
    }
    if (s.type === "only_if" || s.type === "branch") s.conditions.forEach((c) => conditionIssue(c, where, out));
    if (s.type === "branch") {
      stepIssues(s.then, `${where} → Sí`, out);
      stepIssues(s.else, `${where} → No`, out);
    }
  });
}

function conditionIssue(c: FlowCondition, where: string, out: string[]) {
  if (c.type === "text_contains" && c.words.filter((w) => w.trim()).length === 0) out.push(`${where}: escribe al menos una palabra.`);
  if (c.type === "channel_is" && c.channels.length === 0) out.push(`${where}: elige al menos un canal.`);
  if (c.type === "stage_is" && c.stageIds.length === 0) out.push(`${where}: elige al menos una etapa.`);
  if (c.type === "has_tag" && !c.tagId) out.push(`${where}: elige la etiqueta.`);
  if (c.type === "schedule" && c.days.length === 0) out.push(`${where}: elige al menos un día.`);
}

/** Un campo `steps`/`conditions` guardado hace tiempo puede haber quedado viejo: lo que no valida se descarta. */
export function parseSteps(raw: unknown): FlowStep[] {
  if (!Array.isArray(raw)) return [];
  const out: FlowStep[] = [];
  for (const item of raw) {
    const r = stepSchema.safeParse(item);
    if (r.success) out.push(r.data);
  }
  return out;
}

export function parseConditions(raw: unknown): FlowCondition[] {
  if (!Array.isArray(raw)) return [];
  const out: FlowCondition[] = [];
  for (const item of raw) {
    const r = conditionSchema.safeParse(item);
    if (r.success) out.push(r.data);
  }
  return out;
}

export function parseTrigger(raw: unknown): FlowTrigger | null {
  const r = triggerSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/* ------------------------------- eventos --------------------------------- */

/** A quién le tocó un evento y con qué texto (para evaluar condiciones). */
type EventShape = {
  contactId?: string | null;
  conversationId?: string | null;
  text?: string;
  toStageId?: string | null;
};

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

/** Saca de los datos de un evento a quién le tocó. Cada evento trae su forma (ver `server/automations/webhook.ts`). */
export function shapeOf(event: string, data: unknown): EventShape {
  const d = (data ?? {}) as Record<string, unknown>;
  const contact = (d.contact ?? {}) as Record<string, unknown>;
  const message = (d.message ?? {}) as Record<string, unknown>;
  switch (event) {
    case "message.received":
      return { conversationId: str(d.conversationId), contactId: str(contact.id), text: str(message.text) ?? "" };
    case "contact.created":
      return { conversationId: str(d.conversationId), contactId: str(contact.id) };
    case "lead.stage_changed":
      return { contactId: str(d.contactId), toStageId: str(d.toStageId) };
    case "booking.created":
      return { contactId: str(d.contactId), conversationId: str(d.conversationId) };
    case "conversation.handoff":
      return { conversationId: str(d.conversationId) };
    default:
      return {};
  }
}

/* ------------------------- puntos de partida (UI) ------------------------ */

type FlowTemplate = {
  id: string;
  name: string;
  description: string;
  trigger: FlowTrigger;
  conditions: FlowCondition[];
  steps: FlowStep[];
  frequency: FlowFrequency;
};

export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "fuera-de-horario",
    name: "Aviso fuera de horario",
    description: "Cuando escriben fuera de tu horario, avisa que les contestas al abrir.",
    trigger: { type: "message_received" },
    conditions: [{ type: "schedule", days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00", not: true }],
    steps: [
      {
        type: "send_text",
        text: "¡Hola {primer_nombre}! Gracias por escribir a {negocio}. Ahora estamos fuera de horario; te respondemos en cuanto abramos.",
      },
    ],
    frequency: "hourly",
  },
  {
    id: "seguimiento",
    name: "Seguimiento si no contesta",
    description: "Si el cliente no contesta en 24 horas, le escribe; si pasan 2 días más y sigue callado, crea una tarea.",
    trigger: { type: "no_reply", hours: 24 },
    conditions: [],
    steps: [
      { type: "send_text", text: "Hola {primer_nombre}, ¿pudiste ver mi mensaje? Quedo al pendiente 🙂" },
      { type: "wait", minutes: 60 * 48 },
      { type: "only_if", conditions: [{ type: "customer_replied", not: true }] },
      { type: "create_task", title: "Llamar a {nombre}: no ha contestado en 3 días", priority: "media", assignTo: "conversation", dueInHours: 24 },
    ],
    frequency: "always",
  },
  {
    id: "cita-agendada",
    name: "Cita agendada: etiquetar y dar seguimiento",
    description: "Al agendar una cita, agradece y deja una tarea para confirmar asistencia.",
    trigger: { type: "booking_created" },
    conditions: [],
    steps: [
      { type: "send_text", text: "¡Listo, {primer_nombre}! Tu cita quedó agendada. Si necesitas cambiarla, avísanos por aquí." },
      { type: "create_task", title: "Confirmar asistencia de {nombre}", priority: "media", assignTo: "conversation", dueInHours: 24 },
    ],
    frequency: "always",
  },
  {
    id: "traspaso",
    name: "La IA pasó el chat: avisar al equipo",
    description: "Cuando la IA pide a una persona, avisa al dueño por Telegram y deja una tarea.",
    trigger: { type: "handoff" },
    conditions: [],
    steps: [
      { type: "notify_owner", text: "Un cliente ({nombre}) necesita que lo atienda una persona." },
      { type: "create_task", title: "Atender a {nombre} (la IA lo pasó a una persona)", priority: "alta", assignTo: "conversation", dueInHours: 2 },
    ],
    frequency: "always",
  },
  {
    id: "primer-mensaje",
    name: "Primer mensaje: bienvenida o tarea",
    description: "Si es su primer mensaje le da la bienvenida; si ya había escrito antes, deja una tarea para atenderlo.",
    trigger: { type: "message_received" },
    conditions: [],
    steps: [
      {
        type: "branch",
        conditions: [{ type: "first_message" }],
        then: [{ type: "send_text", text: "¡Hola {primer_nombre}! Gracias por escribir a {negocio}. En un momento te atendemos." }],
        else: [
          {
            type: "create_task",
            title: "Atender el mensaje de {nombre}",
            priority: "media",
            assignTo: "conversation",
            dueInHours: 4,
          },
        ],
      },
    ],
    frequency: "hourly",
  },
  {
    id: "palabra-clave",
    name: "Palabra clave: precios",
    description: "Si el mensaje pregunta por precios, etiqueta al contacto y deja una tarea para cotizarle.",
    trigger: { type: "message_received" },
    conditions: [{ type: "text_contains", words: ["precio", "costo", "cotizar", "cotización", "cuánto"] }],
    steps: [
      { type: "add_tag", tagId: "" },
      { type: "create_task", title: "Cotizar a {nombre}", priority: "alta", assignTo: "conversation", dueInHours: 4 },
    ],
    frequency: "daily",
  },
  {
    id: "post-venta",
    name: "Post-venta: agradecer y pedir opinión",
    description: "Cuando un trato pasa a la etapa de cliente, agradece y una semana después pregunta cómo le fue.",
    trigger: { type: "stage_changed", stageId: "" },
    conditions: [],
    steps: [
      { type: "send_text", text: "¡Gracias por tu compra, {primer_nombre}! Cualquier duda aquí estamos." },
      { type: "wait", minutes: 60 * 24 * 7 },
      { type: "send_text", text: "Hola {primer_nombre}, ¿cómo te fue con tu pedido? Tu opinión nos ayuda mucho." },
    ],
    frequency: "once",
  },
];

type MacroTemplate = { id: string; name: string; description: string; steps: FlowStep[] };

export const MACRO_TEMPLATES: MacroTemplate[] = [
  {
    id: "saludo",
    name: "Saludo",
    description: "Un saludo con tu nombre y el del negocio.",
    steps: [{ type: "send_text", text: "¡Hola {primer_nombre}! Soy {asignado} de {negocio}. ¿En qué te puedo ayudar?" }],
  },
  {
    id: "cierre",
    name: "Cierre de venta",
    description: "Pasa el trato a la etapa que elijas, etiqueta y agradece.",
    steps: [
      { type: "move_stage", stageId: "" },
      { type: "add_tag", tagId: "" },
      { type: "send_text", text: "¡Gracias por tu compra, {primer_nombre}! 🙌" },
    ],
  },
  {
    id: "tomar-yo",
    name: "Lo atiendo yo",
    description: "Apaga la IA en este chat y avisa que una persona lo atiende.",
    steps: [
      { type: "set_ai", enabled: false },
      { type: "send_text", text: "Hola {primer_nombre}, te atiende {asignado}. ¡Ya estoy contigo!" },
    ],
  },
];
