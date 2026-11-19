import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { CLIENT_NOTES_MAX, MAX_BULK_CLIENTS, hasChannel, parseClientLines } from "@/lib/client-registry";
import { listClients } from "@/server/clients/verify";

export const dynamic = "force-dynamic";

const field = (max: number) => z.string().trim().max(max).nullable().optional();

const createSchema = z.union([
  z.object({
    name: z.string().trim().min(1).max(120),
    telegramId: field(80),
    messengerId: field(80),
    instagramId: field(80),
    phone: field(30),
    notes: field(CLIENT_NOTES_MAX),
  }),
  /** Pegado en bloque: una línea por cliente (ver `parseClientLines`). */
  z.object({ bulk: z.string().max(200_000) }),
]);

export const GET = withAuth(async (session) => {
  return Response.json({ clients: await listClients(session.organizationId) });
});

export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const db = getDb();

  if ("bulk" in body.data) {
    const { clients, skipped } = parseClientLines(body.data.bulk);
    if (clients.length === 0) {
      return apiError(422, "empty", "No encontré clientes válidos: cada línea necesita nombre y al menos un teléfono o ID.");
    }
    await db.insert(schema.agentClient).values(
      clients.slice(0, MAX_BULK_CLIENTS).map((c) => ({ id: newId("agentClient"), organizationId: session.organizationId, ...c }))
    );
    return Response.json({ added: clients.length, skippedLines: skipped }, { status: 201 });
  }

  const d = body.data;
  const input = {
    name: d.name,
    telegramId: d.telegramId || null,
    messengerId: d.messengerId || null,
    instagramId: d.instagramId || null,
    phone: d.phone || null,
    notes: d.notes || null,
  };
  if (!hasChannel(input)) {
    return apiError(422, "no_channel", "Pon al menos un teléfono o un ID (Telegram, Messenger o Instagram) para reconocerlo.");
  }
  const [row] = await db
    .insert(schema.agentClient)
    .values({ id: newId("agentClient"), organizationId: session.organizationId, ...input })
    .returning();
  return Response.json({ client: row }, { status: 201 });
});
