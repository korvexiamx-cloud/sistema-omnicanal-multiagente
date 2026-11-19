import { z } from "zod";

/**
 * Acción tipada del agente: exactamente UNA por turno (FR-021).
 * El servidor valida cada acción contra sus allowlists (etapas de la org);
 * lo que no valida se degrada, nunca se ejecuta a ciegas.
 */
const baseActions = [
  z.object({ action: z.literal("none") }),
  z.object({
    action: z.literal("reply"),
    text: z.string().min(1),
    /**
     * IDs (marcados como [id:...] en el prompt) de entradas del knowledge
     * base o artículos del catálogo CON adjunto que esta respuesta usa. El
     * sistema manda ese archivo (imagen/video) además del texto — ver
     * `resolveMediaFiles` en pipeline.ts. Ids que no existen o sin adjunto
     * se ignoran en silencio, nunca tumban la respuesta.
     */
    mediaRefs: z.array(z.string()).optional(),
    /**
     * Mensajes adicionales que salen DESPUÉS de `text`, uno por burbuja y en
     * orden (máx. 5). Sin esto el modelo solo podía mandar un mensaje por turno
     * y, al anunciar «te presento un par de opciones:», la lista nunca salía.
     */
    followUps: z.array(z.string().trim().min(1)).max(5).optional(),
    /**
     * Modo agente: `true` = esta respuesta NO lleva fichas de catálogo (foto, video, precio) aunque nombre un artículo:
     * reembolsos, devoluciones, cancelaciones, garantías, facturas, quejas y regateo. En modo clásico lo decide una lista
     * de palabras del código; en modo agente lo decide el modelo. Se ignora en modo clásico.
     */
    noCards: z.boolean().optional(),
    /**
     * `true` = se rechaza al cliente porque su giro o producto no se puede atender (p. ej. lo prohíben las políticas de Meta):
     * no se manda ninguna ficha ni precio del catálogo, aunque haya preguntado cuánto cuesta. Vale en cualquier modo.
     */
    noOffer: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("update_lead"),
    // Opcional a propósito (igual que `stage` en move_stage): si el modelo manda solo la ficha, el turno no se descarta
    // entero —se perdía el dato del cliente y solo se rescataba el texto—; sin nota simplemente no se agrega una.
    note: z.string().optional(),
    /**
     * Datos estructurados que el cliente dio ({"ciudad":"Ciudad A"}):
     * van a la Ficha del contacto, no solo a Notas. Escalares; lo demás lo
     * descarta `normalizeFicha`.
     */
    ficha: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    reply: z.string().optional(),
  }),
  z.object({
    action: z.literal("move_stage"),
    // Opcional a propósito: si el modelo olvida la etapa, el turno no se
    // descarta entero — se degrada a su `reply` (ver pipeline.ts).
    stage: z.string().min(1).optional(),
    reply: z.string().optional(),
  }),
  z.object({
    action: z.literal("handoff"),
    reason: z.string().optional(),
    farewell: z.string().optional(),
  }),
  z.object({
    action: z.literal("assign_agent"),
    /** Nombre EXACTO de la lista de EQUIPO del prompt. */
    agent: z.string().min(1),
    reply: z.string().optional(),
  }),
  /**
   * Bandeja «Ayúdame»: el agente no sabe algo y se lo pregunta al dueño en vez
   * de inventar. `reply` es lo que ve el cliente («lo confirmo y te aviso»);
   * `question`/`context` son internos y NUNCA llegan al cliente.
   */
  z.object({
    action: z.literal("ask_owner"),
    question: z.string().min(1),
    context: z.string().optional(),
    reply: z.string().optional(),
  }),
] as const;

/**
 * 015 — Las dos acciones de agenda. Solo se registran si esta instancia tiene
 * la bandera encendida: donde no hay agenda, el modelo ni siquiera puede
 * nombrarlas.
 *
 * `reply` es una introducción opcional, NO la lista de horarios: los horarios
 * los pega el motor con las etiquetas reales. Y `startUtc` tiene que ser
 * exactamente uno de los que el sistema ofreció — si no, el motor lo rechaza y
 * se re-ofrece.
 */
const agendaActions = [
  z.object({
    action: z.literal("offer_slots"),
    reply: z.string().optional(),
    /** Nombre EXACTO del servicio de la lista, cuando el negocio tiene servicios. */
    service: z.string().optional(),
    /** Nombre del profesional, solo si el cliente pidió uno en particular. */
    professional: z.string().optional(),
    /** Nombre EXACTO del lugar (salón, sala…) cuando el cliente quiere RESERVAR un lugar. */
    location: z.string().optional(),
    /** Duración en minutos al reservar un lugar (solo si el cliente la dijo). */
    minutes: z.number().int().min(15).max(720).optional(),
    /** Personas que van en la cita, SOLO si el cliente dijo que van varias (el sistema ajusta duración y precio). */
    people: z.number().int().min(1).max(50).optional(),
    /**
     * Día EXACTO que el cliente pidió ("el viernes 3 de octubre"), en
     * YYYY-MM-DD y en la zona del negocio — NO el rango que ya se enseñó.
     * Con esto el motor consulta la disponibilidad REAL de ese día en vez de
     * que el modelo decida "no hay" de memoria.
     */
    day: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  }),
  z.object({
    action: z.literal("book_slot"),
    startUtc: z.string().min(1),
    reply: z.string().optional(),
  }),
  /**
   * Reagendar y cancelar la cita ACTIVA del cliente. Mismas reglas que
   * book_slot: el motor mueve solo a un horario que el sistema ya ofreció en
   * esta conversación, y el texto final lo arma el motor.
   */
  z.object({
    action: z.literal("reschedule_booking"),
    startUtc: z.string().min(1),
    reply: z.string().optional(),
  }),
  z.object({
    action: z.literal("cancel_booking"),
    reply: z.string().optional(),
  }),
] as const;

/**
 * Pagos — una sola acción: mandar un link de cobro. `amountCents` es
 * OPCIONAL: si el trato ya tiene un monto capturado en el pipeline, el
 * sistema lo usa; el modelo solo lo manda cuando el cliente acordó un precio
 * que el pipeline todavía no tiene (p. ej. un catálogo con varios artículos
 * sumados). Sin ninguno de los dos, la acción se degrada — jamás se inventa
 * un monto.
 */
const pagosActions = [
  z.object({
    action: z.literal("send_payment_link"),
    amountCents: z.number().int().positive().optional(),
    description: z.string().min(1),
    reply: z.string().optional(),
  }),
] as const;

/**
 * Cotizaciones — armar y mandar una cotización con artículos del CATÁLOGO.
 * `name` debe ser el nombre EXACTO del artículo; el servidor lo resuelve
 * contra el catálogo y toma el precio de ahí, nunca del modelo. Nombres que
 * no existen se ignoran; si ninguno resuelve, la acción se degrada.
 */
const cotizacionActions = [
  z.object({
    action: z.literal("send_quote"),
    items: z
      .array(
        z.object({
          name: z.string().min(1),
          quantity: z.number().positive().max(10000).optional(),
        })
      )
      .min(1)
      .max(20),
    reply: z.string().optional(),
  }),
] as const;

/**
 * Tarjeta del profesional (023): cuando el cliente pregunta por un especialista
 * o por quién lo atenderá, el sistema le manda la tarjeta de esa persona (solo
 * lo que su perfil tiene público). `professional` debe ser el nombre EXACTO de
 * la lista de PERFILES PÚBLICOS; si no resuelve, la acción se degrada. Solo se
 * registra si el negocio activó este disparador.
 */
const proCardActions = [
  z.object({
    action: z.literal("share_professional"),
    professional: z.string().min(1),
    reply: z.string().optional(),
  }),
] as const;

/**
 * Tickets (025) — el agente registra un ticket cuando el cliente reporta un
 * problema, queja o solicitud que requiere seguimiento de una PERSONA. Solo se
 * registra si el negocio lo activó (apagado por defecto). El servidor lo liga
 * a la conversación, evita duplicados y avisa al equipo; `reply` es lo que ve
 * el cliente (sin prometer plazos).
 */
const ticketActions = [
  z.object({
    action: z.literal("create_ticket"),
    title: z.string().min(1).max(200),
    description: z.string().max(2000).optional(),
    priority: z.enum(["baja", "media", "alta", "urgente"]).optional(),
    reply: z.string().optional(),
  }),
] as const;

/**
 * MCP — consultar un dato en un sistema externo del negocio. Solo se registra
 * si esta instancia tiene la bandera `MCP` Y la organización autorizó al menos
 * una herramienta. `server`/`tool` se validan contra la lista autorizada en
 * `runAgentMcpCall`: lo que el modelo invente se rechaza ahí, no se ejecuta.
 */
const mcpActions = [
  z.object({
    action: z.literal("mcp_call"),
    server: z.string().min(1),
    tool: z.string().min(1),
    arguments: z.record(z.string(), z.unknown()).optional(),
    /** Aviso opcional mientras se consulta ("Dame un momento, lo reviso"). */
    reply: z.string().optional(),
  }),
] as const;

/** Segundo paso de una llamada MCP: ya con el resultado, solo falta redactar la respuesta. */
export const mcpFollowUpSchema = z.object({
  action: z.literal("reply"),
  text: z.string().min(1),
});

export const AgentAction = z.discriminatedUnion("action", [
  ...baseActions,
  ...proCardActions,
  ...ticketActions,
  ...agendaActions,
  ...pagosActions,
  ...cotizacionActions,
  ...mcpActions,
]);

/**
 * Cuando la salida del modelo no cumple el esquema pero trae texto para el
 * cliente (`reply`/`text`), se envía ese texto como respuesta simple: nunca
 * ejecuta efectos (etapas, cobros, agenda), solo evita dejar al cliente en
 * silencio.
 */
export function salvageReply(extracted: unknown): AgentActionType | null {
  if (typeof extracted !== "object" || extracted === null) return null;
  const o = extracted as Record<string, unknown>;
  const text = [o.reply, o.text].find(
    (v): v is string => typeof v === "string" && v.trim().length > 0
  );
  return text ? { action: "reply", text: text.trim() } : null;
}

/** El esquema que se le exige al modelo en ESTE turno. */
export function agentActionSchema(opts: {
  agenda: boolean;
  pagos: boolean;
  mcp?: boolean;
  cotizaciones?: boolean;
  /** true = sin `ask_owner` (turno que redacta la respuesta del dueño, o ya hay una consulta abierta). */
  noAskOwner?: boolean;
  /** true = el negocio activó mandar la tarjeta cuando preguntan por un especialista. */
  proCards?: boolean;
  /** true = el negocio dejó que el agente registre tickets. */
  tickets?: boolean;
}) {
  return z.discriminatedUnion("action", [
    ...(opts.noAskOwner
      ? (baseActions.filter(
          (a) => a.shape.action.value !== "ask_owner"
        ) as unknown as typeof baseActions)
      : baseActions),
    ...(opts.agenda ? agendaActions : []),
    ...(opts.pagos ? pagosActions : []),
    ...(opts.cotizaciones ? cotizacionActions : []),
    ...(opts.mcp ? mcpActions : []),
    ...(opts.proCards ? proCardActions : []),
    ...(opts.tickets ? ticketActions : []),
  ]);
}

export type AgentActionType = z.infer<typeof AgentAction>;

/**
 * Resuelve el nombre de etapa devuelto por el modelo contra las etapas reales
 * de la organización (exacto → lower-case). Sin match: degradar a reply/none.
 */
export function resolveStage(
  requested: string,
  stages: { id: string; name: string }[]
): { id: string; name: string } | null {
  const exact = stages.find((s) => s.name === requested.trim());
  if (exact) return exact;
  const lower = requested.trim().toLowerCase();
  const byLower = stages.find((s) => s.name.toLowerCase() === lower);
  if (byLower) return byLower;
  // Cada negocio nombra sus etapas a su modo («Cotización», «Visita agendada»):
  // el modelo a veces omite acentos o signos. Sin ambigüedad, se acepta.
  const key = foldName(requested);
  if (!key) return null;
  const folded = stages.filter((s) => foldName(s.name) === key);
  return folded.length === 1 ? folded[0]! : null;
}

/**
 * Etapa a la que el MODELO puede mover un lead: solo las abiertas. «Ganado» lo fija el código (pago confirmado) y
 * «Perdido» también (baja explícita del cliente): una frase mal leída no debe sacar a nadie del embudo.
 */
export function resolveOpenStage<T extends { id: string; name: string; kind?: "open" | "won" | "lost" }>(
  requested: string,
  stages: T[]
): T | null {
  const open = stages.filter((s) => !s.kind || s.kind === "open");
  return (resolveStage(requested, open) as T | null) ?? null;
}

/** Minúsculas, sin acentos ni signos: «Cotización ✅» → «cotizacion». */
function foldName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

/**
 * Resuelve el nombre de agente devuelto por el modelo contra el EQUIPO real
 * de la organización (exacto → lower-case). Sin match: degradar a reply/none
 * — jamás asignar a ciegas.
 */
export function resolveAgent(
  requested: string,
  agents: { id: string; name: string }[]
): { id: string; name: string } | null {
  const exact = agents.find((a) => a.name === requested.trim());
  if (exact) return exact;
  const lower = requested.trim().toLowerCase();
  return agents.find((a) => a.name.toLowerCase() === lower) ?? null;
}

/** Degrada una acción que no se pudo ejecutar (FR-021 / contrato ai.md). */
export function degradeAction(action: AgentActionType): AgentActionType {
  if (
    action.action === "move_stage" ||
    action.action === "offer_slots" ||
    action.action === "book_slot" ||
    action.action === "reschedule_booking" ||
    action.action === "cancel_booking" ||
    action.action === "send_payment_link" ||
    action.action === "send_quote" ||
    action.action === "mcp_call" ||
    action.action === "assign_agent" ||
    action.action === "share_professional" ||
    action.action === "create_ticket" ||
    action.action === "ask_owner"
  ) {
    return action.reply
      ? { action: "reply", text: action.reply }
      : { action: "none" };
  }
  return action;
}

/** Texto que el cliente vería por esta acción (null si no manda texto). */
export function outgoingText(action: AgentActionType): string | null {
  // Los guardias revisan TODO lo que verá el cliente, también los mensajes extra.
  if (action.action === "reply") return [action.text, ...(action.followUps ?? [])].join("\n\n");
  if ("reply" in action && typeof action.reply === "string") return action.reply;
  // "handoff" no trae "reply" -- su texto visible es "farewell". Sin esto,
  // cualquier guardia que llame outgoingText() (anti-silencio, anti-
  // alucinación de políticas) ve `null` y nunca revisa lo que el modelo
  // realmente le manda al cliente en una despedida de handoff.
  if ("farewell" in action && typeof action.farewell === "string") return action.farewell;
  return null;
}

/** Compara mensajes ignorando mayúsculas, acentos, emojis y espacios. */
export function normalizeForRepeat(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * ¿Es prácticamente el mismo mensaje? Similitud de palabras (Jaccard) sobre el
 * texto normalizado: atrapa repeticiones con cambios mínimos ("Entiendo, …"
 * vs "…"), no solo copias exactas.
 */
export function isNearRepeat(a: string, b: string, threshold = 0.7): boolean {
  const wa = new Set(normalizeForRepeat(a).split(" ").filter(Boolean));
  const wb = new Set(normalizeForRepeat(b).split(" ").filter(Boolean));
  if (wa.size === 0 || wb.size === 0) return false;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / (wa.size + wb.size - shared) >= threshold;
}

/**
 * Etapa «Interesado»: la tercera etapa abierta. Pedir precio u horarios es interés real; lo decide el código con
 * esa señal (el modelo casi nunca usa move_stage). Solo avanza: quien ya está en esa etapa o más adelante no se
 * mueve, y sin tres etapas abiertas no hay nada que hacer.
 */
export function interestedStageId(
  stages: { id: string; kind: "open" | "won" | "lost" }[],
  currentStageId: string | null | undefined
): string | null {
  if (!currentStageId) return null;
  const open = stages.filter((s) => s.kind === "open");
  const idx = open.findIndex((s) => s.id === currentStageId);
  if (idx === -1 || idx >= 2) return null;
  return open[2]?.id ?? null;
}

/**
 * Avance automático de etapa por actividad: el modelo solo puede ejecutar UNA
 * acción por turno (reply o move_stage), y casi siempre elige reply, así que
 * los leads se quedaban en la primera etapa aunque el cliente ya estuviera
 * conversando. Si el lead sigue en la primera etapa abierta y el cliente
 * escribió, se pasa a la siguiente etapa abierta (p. ej. Nuevo → En
 * conversación). Es solo el primer escalón: Interesado/Perdido siguen siendo
 * decisión del modelo. Devuelve null si no corresponde mover.
 */
export function autoAdvanceStage(
  stages: { id: string; kind: "open" | "won" | "lost" }[],
  currentStageId: string | null | undefined
): string | null {
  if (!currentStageId) return null;
  const open = stages.filter((s) => s.kind === "open");
  if (open.length < 2) return null;
  return open[0]?.id === currentStageId ? (open[1]?.id ?? null) : null;
}
