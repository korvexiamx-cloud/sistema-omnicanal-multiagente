/**
 * Simulador de conversaciones del agente: corre el pipeline REAL (atajos de código, prompt, filtros de salida) contra
 * una base Postgres REAL en memoria (PGlite, con todas las migraciones) y un modelo con GUION. Cero tokens, cero red,
 * determinista. Sirve para fijar el comportamiento del agente: cada falla que se reporte se vuelve un escenario.
 *
 * Uso (en la prueba, antes de importar nada del servidor):
 *   vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
 *   vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
 *   const sim = await createSim({ ... });
 *   const r = await sim.say("Hola", model.reply("¡Hola! ¿En qué te ayudo?"));
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";

process.env.APP_BASE_URL ??= "http://localhost:3000";
process.env.DATABASE_URL ??= "postgresql://sim:sim@localhost:5432/sim";
process.env.BETTER_AUTH_SECRET ??= "sim-secret-sim-secret-sim-secret";
process.env.META_WEBHOOK_VERIFY_TOKEN ??= "sim-verify-token";
// Las funciones que la instancia del operador tiene encendidas en producción.
process.env.AGENDA ??= "on";
process.env.CATALOGO ??= "on";
process.env.CHANNELS ??= "whatsapp,instagram,messenger,telegram,email,webchat";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");

type Db = ReturnType<typeof drizzle>;
let dbPromise: Promise<{ client: unknown; db: Db }> | null = null;

/**
 * Una sola base por archivo de prueba. Por defecto PGlite en memoria (rápido, sin instalar nada). Con `SIM_PG_URL`
 * (una URL de Postgres REAL, p. ej. el servicio de CI o uno local) cada archivo crea su propia base vacía en ese
 * servidor y aplica las migraciones con el MISMO migrador que usa producción (`scripts/migrate.mjs`): así las
 * pruebas ven conexiones concurrentes, bloqueos y restricciones de verdad.
 */
export function simDb() {
  dbPromise ??= (async () => {
    const dir = path.resolve(import.meta.dirname, "../../../drizzle");
    const schema = await import("@/lib/db/schema");
    const pgUrl = process.env.SIM_PG_URL;
    if (pgUrl) {
      const postgres = (await import("postgres")).default;
      const { drizzle: drizzlePg } = await import("drizzle-orm/postgres-js");
      const { migrate } = await import("drizzle-orm/postgres-js/migrator");
      const name = `sim_${process.pid}_${Math.random().toString(36).slice(2, 10)}`;
      const admin = postgres(pgUrl, { max: 1, onnotice: () => {} });
      await admin.unsafe(`create database ${name}`);
      // Las columnas son `timestamp` SIN zona y `defaultNow()` usa la zona del servidor: producción corre en UTC, así que
      // la base de pruebas también (un servidor local en otra zona haría que `now()` y las fechas de JS no coincidan).
      await admin.unsafe(`alter database ${name} set timezone to 'UTC'`);
      await admin.end();
      const url = new URL(pgUrl);
      url.pathname = `/${name}`;
      const client = postgres(url.toString(), { max: 10, onnotice: () => {} });
      await migrate(drizzlePg(client), { migrationsFolder: dir });
      return { client, db: drizzlePg(client, { schema }) as unknown as Db };
    }
    const journal = JSON.parse(readFileSync(path.join(dir, "meta/_journal.json"), "utf8")) as {
      entries: { tag: string }[];
    };
    const client = new PGlite();
    for (const e of journal.entries) {
      await client.exec(readFileSync(path.join(dir, `${e.tag}.sql`), "utf8").replace(/--> statement-breakpoint/g, ""));
    }
    return { client, db: drizzle(client, { schema }) as unknown as Db };
  })();
  return dbPromise;
}

/**
 * Calienta lo lento (migrar ~180 archivos y cargar TODO el grafo del servidor, 10-60 s con la máquina ocupada) para que no
 * se lo coma la primera prueba. Úsalo así: `beforeAll(warmUp, 180_000)`.
 */
export async function warmUp() {
  await simDb();
  await import("@/server/ai/pipeline");
}

/** Sustituto de `@/lib/db`. */
export async function dbModule() {
  const schema = await import("@/lib/db/schema");
  const { db } = await simDb();
  return { getDb: () => db, schema };
}

/* ------------------------------- modelo con guion ------------------------------- */

export type ModelCall = { messages: { role: string; content: string }[] };
type Scripted = unknown | ((call: ModelCall) => unknown);

const queue: Scripted[] = [];
export const modelCalls: ModelCall[] = [];

/** Constructores de las acciones que puede devolver el modelo. */
export const model = {
  reply: (text: string, extra: Record<string, unknown> = {}) => ({ action: "reply", text, ...extra }),
  none: () => ({ action: "none" }),
  handoff: (farewell?: string, reason?: string) => ({ action: "handoff", farewell, reason }),
  action: (a: Record<string, unknown>) => a,
};

/** Sustituto de `@/lib/ai`: `chatJson` saca la siguiente respuesta del guion (y valida contra el esquema real). */
export function aiModule(original: Record<string, unknown>) {
  return {
    ...original,
    isAiConfiguredForOrg: async () => true,
    chatJson: async (schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: unknown } }, messages: ModelCall["messages"]) => {
      const call = { messages };
      modelCalls.push(call);
      if (queue.length === 0) {
        throw new Error(
          "El modelo fue consultado pero el escenario no le dio guion para este turno (¿debía contestarlo un atajo de código?)."
        );
      }
      const next = queue.shift()!;
      const value = typeof next === "function" ? (next as (c: ModelCall) => unknown)(call) : next;
      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        return { ok: false, error: "invalid_output", detail: `Guion fuera del esquema: ${JSON.stringify(value)}` };
      }
      return { ok: true, data: parsed.data, raw: JSON.stringify(value) };
    },
  };
}

/* ------------------------------- envío al cliente ------------------------------- */

/** Sustituto de `@/server/inbox/send`: en vez de llamar a Meta, guarda lo que SALDRÍA hacia el cliente. */
export async function sendModule(original: Record<string, unknown>) {
  const { getDb, schema } = await dbModule();
  const { newId } = await import("@/lib/db/ids");
  const save = async (input: { conversationId: string; organizationId: string; text?: string; caption?: string; aiGenerated?: boolean }, type: string) => {
    const id = newId("message");
    const now = new Date();
    await getDb().insert(schema.message).values({
      id,
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      direction: "out",
      type,
      text: input.text ?? input.caption ?? null,
      status: "sent",
      aiGenerated: input.aiGenerated ?? false,
      waTimestamp: now,
    } as never);
    return { messageId: id } as never;
  };
  return {
    ...original,
    sendText: (i: never) => save(i, "text"),
    sendMediaMessage: (i: never) => save(i, "image"),
    sendVoiceReply: (i: never) => save(i, "audio"),
  };
}

/* --------------------------------- el negocio --------------------------------- */

export type SimBusiness = {
  /** "real" (por defecto): conversación de cliente por chat web, con TODOS los atajos de producción. "sandbox": la de «Probar agente» (24 atajos distintos). */
  mode?: "real" | "sandbox";
  name?: string;
  /** Campos de `agent_profile` (prompt, comportamiento, saludo…). */
  agent?: Record<string, unknown>;
  /** Campos de `organization`. */
  organization?: Record<string, unknown>;
};

export type SimMessage = { direction: "in" | "out"; text: string | null };

export async function createSim(business: SimBusiness = {}) {
  const { db } = await simDb();
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const { seedOrganizationDefaults } = await import("@/server/auth/on-signup");
  const { runAgentTurn } = await import("@/server/ai/pipeline");
  const { eq, and, asc } = await import("drizzle-orm");
  const sandbox = business.mode === "sandbox";

  const organizationId = newId("organization");
  await db.insert(schema.organization).values({
    id: organizationId,
    name: business.name ?? "Negocio de prueba",
    // Sin plan el agente queda en pausa (a propósito): el negocio simulado tiene plan vitalicio.
    billingCycle: "vitalicio",
    ...(business.organization ?? {}),
  } as never);
  await db.transaction(async (tx) => {
    await seedOrganizationDefaults(tx as never, organizationId);
  });
  await db
    .update(schema.agentProfile)
    .set({ enabled: true, ...(business.agent ?? {}) } as never)
    .where(eq(schema.agentProfile.organizationId, organizationId));

  const contactId = newId("contact");
  await db.insert(schema.contact).values({
    id: contactId,
    organizationId,
    channel: "webchat",
    waIdentity: `sim-${contactId}`,
    name: "Cliente de prueba",
  } as never);
  const conversationId = newId("conversation");
  await db.insert(schema.conversation).values({
    id: conversationId,
    organizationId,
    contactId,
    channel: "webchat",
    isTest: sandbox,
    aiEnabled: true,
  } as never);

  queue.length = 0;
  modelCalls.length = 0;

  async function messages() {
    return db
      .select()
      .from(schema.message)
      .where(eq(schema.message.conversationId, conversationId))
      .orderBy(asc(schema.message.createdAt), asc(schema.message.id));
  }

  let clock = Date.now();
  return {
    organizationId,
    conversationId,
    db,
    /** Todos los mensajes de la conversación, en orden. */
    messages,
    /**
     * Bandeja «Ayúdame»: el dueño ya contestó y corre el turno que le redacta el dato al cliente. Devuelve solo lo nuevo
     * que salió hacia el cliente; `script` = lo que contestará el modelo.
     */
    async ownerAnswer(question: string, answer: string, ...script: Scripted[]) {
      queue.length = 0;
      queue.push(...script);
      const callsBefore = modelCalls.length;
      const outBefore = (await messages()).filter((m) => m.direction === "out").length;
      await runAgentTurn(conversationId, { ownerAnswer: { question, answer } });
      const out = (await messages()).filter((m) => m.direction === "out").slice(outBefore);
      return {
        replies: out.map((m) => m.text ?? ""),
        text: out.map((m) => m.text ?? "").join("\n"),
        modelCalls: modelCalls.length - callsBefore,
        lastPrompt: modelCalls[modelCalls.length - 1]?.messages ?? [],
      };
    },
    /**
     * Manda un mensaje del cliente y corre UN turno. `script` = lo que contestará el modelo si lo consultan (varios si
     * el turno reintenta). Sin guion, el modelo NO debe ser consultado: si lo es, el turno falla. Devuelve solo lo
     * NUEVO que salió hacia el cliente en este turno.
     */
    async say(text: string, ...script: Scripted[]) {
      queue.length = 0;
      queue.push(...script);
      const callsBefore = modelCalls.length;
      const outBefore = (await messages()).filter((m) => m.direction === "out").length;
      clock += 5_000;
      const now = new Date(clock);
      await db.insert(schema.message).values({
        id: newId("message"),
        organizationId,
        conversationId,
        direction: "in",
        type: "text",
        text,
        status: "delivered",
        waTimestamp: now,
        createdAt: now,
      } as never);
      await db
        .update(schema.conversation)
        .set({ lastInboundAt: now, lastMessageAt: now, updatedAt: now })
        .where(eq(schema.conversation.id, conversationId));
      await runAgentTurn(conversationId);
      const out = (await messages()).filter((m) => m.direction === "out").slice(outBefore);
      return {
        replies: out.map((m) => m.text ?? ""),
        /** Todo lo que se mandó junto, para buscar frases. */
        text: out.map((m) => m.text ?? "").join("\n"),
        modelCalls: modelCalls.length - callsBefore,
        /** Mensajes que recibió el modelo en su última consulta (system + historial). */
        lastPrompt: modelCalls[modelCalls.length - 1]?.messages ?? [],
        /** Respuestas del guion que sobraron (el turno no las pidió). */
        leftover: queue.length,
      };
    },
    async conversation() {
      const rows = await db.select().from(schema.conversation).where(eq(schema.conversation.id, conversationId));
      return rows[0]!;
    },
    async lead() {
      return db.select().from(schema.lead).where(and(eq(schema.lead.organizationId, organizationId)));
    },
  };
}
