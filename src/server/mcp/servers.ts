import { and, asc, eq } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { McpError, callTool, listTools, type McpTool } from "@/server/mcp/client";

const MAX_SERVERS_PER_ORG = 5;

type Row = typeof schema.mcpServer.$inferSelect;

function tokenOf(row: Row): string | null {
  if (!row.tokenCipher || !row.tokenIv || !row.tokenTag) return null;
  return decryptSecret({ cipher: row.tokenCipher, iv: row.tokenIv, tag: row.tokenTag });
}

/** Lo que ve la pantalla: nunca el token, solo si existe. */
type McpServerView = {
  id: string;
  name: string;
  url: string;
  hasToken: boolean;
  enabled: boolean;
  tools: { name: string; description: string }[];
  allowedTools: string[];
  lastCheckedAt: string | null;
  lastError: string | null;
};

function view(row: Row): McpServerView {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    hasToken: Boolean(row.tokenCipher),
    enabled: row.enabled,
    tools: (row.tools ?? []).map((t) => ({ name: t.name, description: t.description })),
    allowedTools: row.allowedTools,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    lastError: row.lastError,
  };
}

export async function listMcpServers(organizationId: string): Promise<McpServerView[]> {
  const rows = await getDb()
    .select()
    .from(schema.mcpServer)
    .where(scoped(schema.mcpServer.organizationId, organizationId))
    .orderBy(asc(schema.mcpServer.createdAt));
  return rows.map(view);
}

async function getRow(organizationId: string, id: string): Promise<Row | null> {
  const rows = await getDb()
    .select()
    .from(schema.mcpServer)
    .where(scoped(schema.mcpServer.organizationId, organizationId, eq(schema.mcpServer.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createMcpServer(
  organizationId: string,
  input: { name: string; url: string; token?: string | null }
): Promise<{ ok: true; server: McpServerView } | { ok: false; code: "limit" | "duplicate" }> {
  const db = getDb();
  const existing = await db
    .select({ id: schema.mcpServer.id, name: schema.mcpServer.name })
    .from(schema.mcpServer)
    .where(scoped(schema.mcpServer.organizationId, organizationId));
  if (existing.length >= MAX_SERVERS_PER_ORG) return { ok: false, code: "limit" };
  if (existing.some((e) => e.name.toLowerCase() === input.name.toLowerCase())) return { ok: false, code: "duplicate" };

  const enc = input.token ? encryptSecret(input.token) : null;
  const id = newId("mcpServer");
  await db.insert(schema.mcpServer).values({
    id,
    organizationId,
    name: input.name,
    url: input.url,
    tokenCipher: enc?.cipher ?? null,
    tokenIv: enc?.iv ?? null,
    tokenTag: enc?.tag ?? null,
  });
  await refreshMcpTools(organizationId, id);
  return { ok: true, server: view((await getRow(organizationId, id))!) };
}

export async function updateMcpServer(
  organizationId: string,
  id: string,
  patch: {
    name?: string;
    url?: string;
    /** string = reemplazar, null = quitar, undefined = conservar. */
    token?: string | null;
    enabled?: boolean;
    allowedTools?: string[];
  }
): Promise<McpServerView | null> {
  const row = await getRow(organizationId, id);
  if (!row) return null;
  const set: Partial<typeof schema.mcpServer.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.url !== undefined) set.url = patch.url;
  if (patch.enabled !== undefined) set.enabled = patch.enabled;
  if (patch.token !== undefined) {
    const enc = patch.token ? encryptSecret(patch.token) : null;
    set.tokenCipher = enc?.cipher ?? null;
    set.tokenIv = enc?.iv ?? null;
    set.tokenTag = enc?.tag ?? null;
  }
  if (patch.allowedTools !== undefined) {
    // Solo se pueden autorizar herramientas que el servidor realmente anunció.
    const known = new Set((row.tools ?? []).map((t) => t.name));
    set.allowedTools = patch.allowedTools.filter((t) => known.has(t));
  }
  await getDb()
    .update(schema.mcpServer)
    .set(set)
    .where(and(eq(schema.mcpServer.id, id), eq(schema.mcpServer.organizationId, organizationId)));
  if (patch.url !== undefined || patch.token !== undefined) await refreshMcpTools(organizationId, id);
  return view((await getRow(organizationId, id))!);
}

export async function deleteMcpServer(organizationId: string, id: string): Promise<boolean> {
  const deleted = await getDb()
    .delete(schema.mcpServer)
    .where(and(eq(schema.mcpServer.id, id), eq(schema.mcpServer.organizationId, organizationId)))
    .returning({ id: schema.mcpServer.id });
  return deleted.length > 0;
}

/** Pregunta al servidor qué herramientas tiene y lo guarda (o guarda el error). */
export async function refreshMcpTools(organizationId: string, id: string): Promise<McpServerView | null> {
  const row = await getRow(organizationId, id);
  if (!row) return null;
  let tools: McpTool[] | null = null;
  let error: string | null = null;
  try {
    tools = await listTools({ url: row.url, token: tokenOf(row) });
  } catch (err) {
    error = err instanceof McpError ? err.message : "No se pudo consultar el servidor";
  }
  const names = new Set((tools ?? row.tools ?? []).map((t) => t.name));
  await getDb()
    .update(schema.mcpServer)
    .set({
      ...(tools ? { tools } : {}),
      // Una herramienta que el servidor ya no anuncia deja de estar autorizada.
      allowedTools: row.allowedTools.filter((t) => names.has(t)),
      lastCheckedAt: new Date(),
      lastError: error,
      updatedAt: new Date(),
    })
    .where(eq(schema.mcpServer.id, id));
  return view((await getRow(organizationId, id))!);
}

/** Herramientas que el agente puede usar AHORA: servidores activos, solo las autorizadas. */
type AgentMcpTool = { server: string; name: string; description: string; inputSchema: unknown };

export async function getAgentMcpTools(organizationId: string): Promise<AgentMcpTool[]> {
  const rows = await getDb()
    .select()
    .from(schema.mcpServer)
    .where(scoped(schema.mcpServer.organizationId, organizationId, eq(schema.mcpServer.enabled, true)))
    .orderBy(asc(schema.mcpServer.createdAt));
  return rows.flatMap((r) =>
    (r.tools ?? [])
      .filter((t) => r.allowedTools.includes(t.name))
      .map((t) => ({ server: r.name, name: t.name, description: t.description, inputSchema: t.inputSchema }))
  );
}

/**
 * Ejecuta una llamada del agente. La herramienta tiene que estar en la lista
 * autorizada (`getAgentMcpTools`): lo que el modelo invente se rechaza aquí,
 * no en el prompt.
 */
export async function runAgentMcpCall(
  organizationId: string,
  call: { server: string; tool: string; arguments?: Record<string, unknown> }
): Promise<{ ok: true; text: string } | { ok: false; reason: "not_allowed" | "failed"; detail: string }> {
  const rows = await getDb()
    .select()
    .from(schema.mcpServer)
    .where(scoped(schema.mcpServer.organizationId, organizationId, eq(schema.mcpServer.enabled, true)));
  const row = rows.find((r) => r.name === call.server);
  if (!row || !row.allowedTools.includes(call.tool) || !(row.tools ?? []).some((t) => t.name === call.tool)) {
    return { ok: false, reason: "not_allowed", detail: `${call.server}/${call.tool}` };
  }
  try {
    const text = await callTool({ url: row.url, token: tokenOf(row) }, call.tool, call.arguments ?? {});
    return { ok: true, text };
  } catch (err) {
    return { ok: false, reason: "failed", detail: err instanceof McpError ? err.message : "error desconocido" };
  }
}
