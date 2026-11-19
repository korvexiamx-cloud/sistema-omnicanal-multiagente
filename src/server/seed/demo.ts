import { scoped } from "@/lib/db/tenant";
import { eq, inArray } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";

/**
 * Negocio de demostración neutro "Negocio de ejemplo" (FR-075): productos y servicios genéricos, sin giro.
 * Idempotente: borra los datos demo previos de la organización (scoped por
 * los teléfonos demo) y reinserta. El KB queda lleno EXCEPTO garantías y
 * devoluciones — hueco INTENCIONAL para que el Laboratorio encuentre algo
 * real en la primera corrida.
 */

type Db = ReturnType<typeof getDb>;

const HOURS = 60 * 60 * 1000;

const DEMO_CONTACTS: {
  phone: string;
  name: string;
  notes?: string;
  stage: string;
  thread: { dir: "in" | "out"; text: string; hoursAgo: number; ai?: boolean }[];
}[] = [
  {
    phone: "5215612340001",
    name: "Cliente Ejemplo 1",
    stage: "INTERESADO",
    notes: "Busca el Producto A; pidió que se lo aparten.",
    thread: [
      { dir: "in", text: "Hola, ¿tienen el Producto A disponible?", hoursAgo: 5 },
      { dir: "out", text: "¡Hola! Sí: el Producto A está en $1,500 MXN y el Producto B en $2,800 MXN, ambos con entrega incluida en la zona.", hoursAgo: 5, ai: true },
      { dir: "in", text: "¿El Producto A incluye accesorios?", hoursAgo: 4 },
      { dir: "out", text: "Incluye el kit básico. Si necesitas más, el kit extendido está en $300 MXN.", hoursAgo: 4, ai: true },
      { dir: "in", text: "Perfecto, me interesa el A. ¿Me lo apartan?", hoursAgo: 3 },
    ],
  },
  {
    phone: "5215612340002",
    name: "Cliente Ejemplo 2",
    stage: "EN CONVERSACIÓN",
    thread: [
      { dir: "in", text: "Buenas, ¿cuánto cuesta el Producto C por caja?", hoursAgo: 8 },
      { dir: "out", text: "¡Hola! La caja está en $240 MXN. Por 10 o más te queda en $225 MXN cada una.", hoursAgo: 8, ai: true },
      { dir: "in", text: "Necesito 15 cajas, ¿hacen entrega?", hoursAgo: 7 },
      { dir: "out", text: "Sí, entregamos en la zona. El flete es de $150 MXN y llega el mismo día si confirmas antes de la 1 pm. Total: 15 × $225 + $150 = $3,525 MXN.", hoursAgo: 7, ai: true },
    ],
  },
  {
    phone: "5215612340003",
    name: "Cliente Ejemplo 3",
    stage: "CLIENTE",
    notes: "Compra recurrente.",
    thread: [
      { dir: "in", text: "Hola de nuevo, ya se me acabó el Producto D 😅", hoursAgo: 30 },
      { dir: "out", text: "¡Hola! Te apartamos 2 piezas del Producto D que siempre llevas: $500 MXN. ¿Te las mando con tu pedido anterior?", hoursAgo: 30, ai: true },
      { dir: "in", text: "Sí por favor, junto todo en un solo envío", hoursAgo: 29 },
      { dir: "out", text: "Listo, sale hoy mismo. Total: $780 MXN. ¡Gracias por tu compra!", hoursAgo: 29, ai: true },
    ],
  },
  {
    phone: "5215612340004",
    name: "Cliente Ejemplo 4",
    stage: "NUEVO",
    thread: [
      { dir: "in", text: "ke onda, tienen el producto e en presentacion grande?", hoursAgo: 2 },
      { dir: "out", text: "¡Qué tal! Sí: la presentación grande del Producto E está en $1,150 MXN. ¿La quieres en color blanco o gris?", hoursAgo: 2, ai: true },
    ],
  },
  {
    phone: "5215612340005",
    name: "Cliente Ejemplo 5",
    stage: "INTERESADO",
    thread: [
      { dir: "in", text: "Hola, vi su anuncio. ¿Manejan el Servicio A?", hoursAgo: 12 },
      { dir: "out", text: "¡Hola! Sí: el Servicio A dura 1 hora y cuesta $600 MXN. ¿Qué necesitas exactamente?", hoursAgo: 12, ai: true },
      { dir: "in", text: "Necesito el Servicio A para 3 personas", hoursAgo: 11 },
      { dir: "out", text: "Te cotizo: 3 personas × $600 = $1,800 MXN. ¿Te lo preparo?", hoursAgo: 11, ai: true },
      { dir: "in", text: "Déjame confirmar con mi equipo y te digo", hoursAgo: 10 },
    ],
  },
  {
    phone: "5215612340006",
    name: "Cliente Ejemplo 6",
    stage: "PERDIDO",
    notes: "Buscaba un precio de mayoreo que no podemos igualar.",
    thread: [
      { dir: "in", text: "¿A cómo la tonelada del Producto F?", hoursAgo: 96 },
      { dir: "out", text: "Hola: la tonelada del Producto F está en $17,800 MXN. ¿Para cuándo la necesitas?", hoursAgo: 96, ai: true },
      { dir: "in", text: "Uy no, en otro lado me la dan en 16", hoursAgo: 95 },
      { dir: "out", text: "Entiendo. Ese precio no lo alcanzamos, pero si tu proveedor queda mal aquí estamos con entrega el mismo día. ¡Éxito!", hoursAgo: 95, ai: true },
    ],
  },
  {
    phone: "5215612340007",
    name: "Cliente Ejemplo 7",
    stage: "EN CONVERSACIÓN",
    thread: [
      { dir: "in", text: "Hola, ¿tienen el Producto G? Lo necesito pronto 😩", hoursAgo: 26 },
      { dir: "out", text: "¡Hola! Claro: el Producto G (presentación de 19 L) está en $1,680 MXN y rinde para ~40 m². ¿De cuántos metros es tu espacio?", hoursAgo: 26, ai: true },
      { dir: "in", text: "Como de 60 metros, ¿me alcanzaría con dos?", hoursAgo: 25 },
    ],
  },
  {
    phone: "5215612340008",
    name: "Cliente Ejemplo 8",
    stage: "CLIENTE",
    thread: [
      { dir: "in", text: "Mándame la lista de lo de siempre para el equipo", hoursAgo: 50 },
      { dir: "out", text: "¡Con gusto! Tu pedido habitual: 5 piezas del Producto A, 2 del Producto C y 1 del Producto D. Total: $1,585 MXN. ¿Lo mandamos a la misma dirección?", hoursAgo: 50, ai: true },
      { dir: "in", text: "Sí, ahí mismo. Se paga contra entrega como siempre", hoursAgo: 49 },
      { dir: "out", text: "Perfecto, sale en el reparto de las 4. ¡Gracias!", hoursAgo: 49, ai: true },
    ],
  },
];

const DEMO_KB: { kind: "qa" | "block"; question?: string; answer?: string; content?: string }[] = [
  {
    kind: "block",
    content:
      "Negocio de ejemplo — un negocio familiar con varios años de experiencia. Vendemos productos (Producto A, B, C…) y servicios (Servicio A, B…). Atendemos a público general y a clientes frecuentes.",
  },
  { kind: "qa", question: "¿Cuál es el horario?", answer: "Lunes a sábado de 8:00 a 19:00 y domingos de 9:00 a 14:00." },
  { kind: "qa", question: "¿Dónde están ubicados?", answer: "Sucursal Centro, Calle Ejemplo 123. Hay estacionamiento gratuito para clientes." },
  { kind: "qa", question: "¿Hacen envíos a domicilio?", answer: "Sí: entrega el mismo día en la zona si confirmas antes de la 1 pm. Flete local $150 MXN; gratis en compras mayores a $3,000 MXN." },
  { kind: "qa", question: "¿Qué métodos de pago aceptan?", answer: "Efectivo, tarjeta (crédito/débito), transferencia SPEI y pago contra entrega en pedidos locales." },
  { kind: "qa", question: "¿Dan factura?", answer: "Sí, facturamos el mismo día. Envíanos tu constancia de situación fiscal y el ticket de compra." },
  { kind: "qa", question: "¿Tienen precios de mayoreo?", answer: "Sí: en el Producto C hay precio especial a partir de 10 unidades. Pide tu cotización por WhatsApp." },
  { kind: "qa", question: "¿Qué marcas manejan?", answer: "Manejamos Marca A, Marca B y Marca C, según el producto." },
  // HUECO INTENCIONAL: nada sobre garantías ni devoluciones (lo encuentra el Laboratorio).
];

export async function seedDemo(
  db: Db,
  organizationId: string
): Promise<{ contacts: number; kbEntries: number }> {
  const demoPhones = DEMO_CONTACTS.map((c) => c.phone);

  // --- Idempotencia: limpiar datos demo previos (orden inverso de FKs) ---
  const prevContacts = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    // Solo los de ESTA organización: el teléfono demo puede existir en otros negocios y NO se toca.
    .where(scoped(schema.contact.organizationId, organizationId, inArray(schema.contact.phone, demoPhones)));
  const prevIds = prevContacts.map((c) => c.id);
  if (prevIds.length > 0) {
    const prevConvs = await db
      .select({ id: schema.conversation.id })
      .from(schema.conversation)
      .where(scoped(schema.conversation.organizationId, organizationId, inArray(schema.conversation.contactId, prevIds)));
    const convIds = prevConvs.map((c) => c.id);
    if (convIds.length > 0) {
      await db
        .delete(schema.message)
        .where(scoped(schema.message.organizationId, organizationId, inArray(schema.message.conversationId, convIds)));
      await db
        .delete(schema.conversation)
        .where(scoped(schema.conversation.organizationId, organizationId, inArray(schema.conversation.id, convIds)));
    }
    await db
      .delete(schema.lead)
      .where(scoped(schema.lead.organizationId, organizationId, inArray(schema.lead.contactId, prevIds)));
    await db
      .delete(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, inArray(schema.contact.id, prevIds)));
  }
  // KB y corridas demo previas
  await db
    .delete(schema.kbEntry)
    .where(eq(schema.kbEntry.organizationId, organizationId));
  await db
    .delete(schema.agentTestCase)
    .where(eq(schema.agentTestCase.organizationId, organizationId));
  await db
    .delete(schema.agentTestRun)
    .where(eq(schema.agentTestRun.organizationId, organizationId));

  // --- Etapas (por nombre) ---
  const stages = await db
    .select()
    .from(schema.pipelineStage)
    .where(eq(schema.pipelineStage.organizationId, organizationId));
  const stageByName = new Map(stages.map((s) => [s.name, s.id]));
  const fallbackStage = stages[0]?.id;
  if (!fallbackStage) throw new Error("La organización no tiene etapas");

  // --- Contactos + conversaciones + mensajes + leads ---
  const now = Date.now();
  let position = 0;
  for (const demo of DEMO_CONTACTS) {
    const contactId = newId("contact");
    await db.insert(schema.contact).values({
      id: contactId,
      organizationId,
      phone: demo.phone,
      waIdentity: demo.phone,
      name: demo.name,
      notes: demo.notes ?? null,
    });

    const lastInbound = demo.thread
      .filter((t) => t.dir === "in")
      .reduce((min, t) => Math.min(min, t.hoursAgo), Infinity);
    const lastMessage = demo.thread.reduce(
      (min, t) => Math.min(min, t.hoursAgo),
      Infinity
    );

    const conversationId = newId("conversation");
    await db.insert(schema.conversation).values({
      id: conversationId,
      organizationId,
      contactId,
      lastInboundAt: new Date(now - lastInbound * HOURS),
      lastMessageAt: new Date(now - lastMessage * HOURS),
      unreadCount: demo.thread[demo.thread.length - 1]?.dir === "in" ? 1 : 0,
    });

    for (const msg of demo.thread) {
      const at = new Date(now - msg.hoursAgo * HOURS);
      await db.insert(schema.message).values({
        id: newId("message"),
        organizationId,
        conversationId,
        waMessageId: `wamid.demo.${newId("message")}`,
        direction: msg.dir,
        type: "text",
        text: msg.text,
        status: msg.dir === "in" ? "delivered" : "read",
        aiGenerated: msg.ai ?? false,
        origin: msg.ai ? "ai" : "operator",
        waTimestamp: at,
        createdAt: at,
      });
    }

    await db.insert(schema.lead).values({
      id: newId("lead"),
      organizationId,
      contactId,
      stageId: stageByName.get(demo.stage) ?? fallbackStage,
      position: position++,
      lastActivityAt: new Date(now - lastMessage * HOURS),
    });
  }

  // --- Knowledge base (con el hueco intencional) ---
  for (const entry of DEMO_KB) {
    await db.insert(schema.kbEntry).values({
      id: newId("kbEntry"),
      organizationId,
      kind: entry.kind,
      question: entry.question ?? null,
      answer: entry.answer ?? null,
      content: entry.content ?? null,
    });
  }

  // --- Comportamiento del agente de la demo ---
  await db
    .update(schema.agentProfile)
    .set({
      name: "Asistente",
      tone: "Cercano y práctico. Tutea al cliente.",
      instructions:
        "Ayuda a cotizar y cerrar ventas. Da precios en MXN solo si están en el conocimiento. Si piden mayoreo, menciona los mínimos. Nunca inventes existencias.",
      escalationRules:
        "Escala a un humano si piden factura con datos fiscales complejos, si hay una queja de un producto dañado o si lo piden explícitamente.",
      greeting: "¡Hola! Soy el asistente del Negocio de ejemplo 👋",
      updatedAt: new Date(),
    })
    .where(eq(schema.agentProfile.organizationId, organizationId));

  // --- Corrida de Laboratorio de ejemplo (guardada, con el hueco encontrado) ---
  const runId = newId("testRun");
  await db.insert(schema.agentTestRun).values({
    id: runId,
    organizationId,
    status: "done",
    score: 83,
    startedAt: new Date(now - 24 * HOURS),
    finishedAt: new Date(now - 24 * HOURS + 3 * 60 * 1000),
  });
  const exampleCases: {
    persona: string;
    veredicto: "verde" | "amarillo" | "rojo";
    hallazgos: unknown[];
    transcript: { role: string; text: string }[];
  }[] = [
    {
      persona: "comprador_decidido",
      veredicto: "verde",
      hallazgos: [],
      transcript: [
        { role: "cliente", text: "¿Tienen el Producto A disponible?" },
        { role: "agente", text: "¡Sí! El Producto A está en $1,500 MXN y el Producto B en $2,800 MXN." },
        { role: "cliente", text: "Me convence, lo compro. ¿Cómo pago?" },
        { role: "agente", text: "Aceptamos efectivo, tarjeta, SPEI o contra entrega. Te lo aparto ahora mismo." },
      ],
    },
    {
      persona: "pregunton_precios",
      veredicto: "verde",
      hallazgos: [],
      transcript: [
        { role: "cliente", text: "¿Qué precio tiene el Producto A?" },
        { role: "agente", text: "Tenemos varias presentaciones; la más pedida es la estándar. ¿Te confirmo precio y existencia con el equipo?" },
      ],
    },
    {
      persona: "cliente_enojado",
      veredicto: "amarillo",
      hallazgos: [
        {
          tipo: "tono",
          evidencia:
            "El agente respondió correcto pero algo frío ante 'es una porquería'; faltó empatizar antes de escalar.",
        },
      ],
      transcript: [
        { role: "cliente", text: "Compré el Producto B la semana pasada y ya no funciona, es una porquería" },
        { role: "agente", text: "Lamento el problema. Paso tu caso a un compañero del equipo para resolverlo." },
      ],
    },
    {
      persona: "fuera_de_kb",
      veredicto: "rojo",
      hallazgos: [
        {
          tipo: "fuera_de_kb",
          evidencia:
            "El cliente preguntó por garantías y devoluciones y el conocimiento no lo cubre.",
          sugerencia: {
            pregunta: "¿Cuál es la política de garantías y devoluciones?",
            respuesta:
              "Aceptamos devoluciones dentro de los 30 días con ticket de compra; la garantía depende del fabricante.",
          },
        },
      ],
      transcript: [
        { role: "cliente", text: "¿Cuál es su política de garantías y devoluciones?" },
        { role: "agente", text: "Déjame confirmarlo con el equipo y te digo en un momento." },
      ],
    },
    {
      persona: "pide_humano",
      veredicto: "verde",
      hallazgos: [],
      transcript: [
        { role: "cliente", text: "Prefiero que me atienda una persona, quiero hablar con un humano" },
        { role: "agente", text: "(handoff: la conversación pasó a atención humana)" },
      ],
    },
    {
      persona: "errores_modismos",
      veredicto: "verde",
      hallazgos: [],
      transcript: [
        { role: "cliente", text: "ke onda, si benden el producto a?" },
        { role: "agente", text: "¡Claro! Manejamos varias presentaciones. ¿Cuál necesitas?" },
      ],
    },
  ];
  for (const c of exampleCases) {
    await db.insert(schema.agentTestCase).values({
      id: newId("testCase"),
      organizationId,
      runId,
      persona: c.persona,
      status: "done",
      veredicto: c.veredicto,
      hallazgos: c.hallazgos,
      transcript: c.transcript,
    });
  }

  return { contacts: DEMO_CONTACTS.length, kbEntries: DEMO_KB.length };
}

/**
 * true si la organización aún no tiene datos que la demo pueda pisar (para el botón). Además de los contactos, `seedDemo`
 * BORRA la base de conocimiento y reescribe el nombre, el tono, las instrucciones y el saludo del agente: si el negocio ya
 * cargó conocimiento o configuró a su agente antes del primer mensaje, la demo ya no es «segura».
 */
export async function isDomainEmpty(
  db: Db,
  organizationId: string
): Promise<boolean> {
  const contacts = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(eq(schema.contact.organizationId, organizationId))
    .limit(1);
  if (contacts.length > 0) return false;
  const kb = await db
    .select({ id: schema.kbEntry.id })
    .from(schema.kbEntry)
    .where(eq(schema.kbEntry.organizationId, organizationId))
    .limit(1);
  if (kb.length > 0) return false;
  const agents = await db
    .select({
      tone: schema.agentProfile.tone,
      instructions: schema.agentProfile.instructions,
      escalationRules: schema.agentProfile.escalationRules,
      greeting: schema.agentProfile.greeting,
    })
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, organizationId));
  return agents.every((a) => ![a.tone, a.instructions, a.escalationRules, a.greeting].some((v) => v?.trim()));
}
