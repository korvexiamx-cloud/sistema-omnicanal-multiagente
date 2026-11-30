import { ExtractError, assertPublicHost } from "@/server/kb/extract";

/**
 * Cliente mínimo de MCP sobre HTTP "streamable" (JSON-RPC por POST). Sin SDK:
 * solo `initialize` → `notifications/initialized` → `tools/list` | `tools/call`.
 * Cada operación abre su propia sesión corta; no se conserva estado entre
 * llamadas (el volumen de un agente de WhatsApp no lo justifica).
 *
 * El servidor lo da el usuario del tenant y el CRM lo llama por él, así que se
 * aplican las mismas guardas anti-SSRF que a las páginas web del conocimiento
 * (sin IPs privadas ni hosts locales) y no se siguen redirects.
 */

export class McpError extends Error {}

export type McpTool = { name: string; description: string; inputSchema: unknown };

const PROTOCOL_VERSION = "2025-03-26";
const TIMEOUT_MS = 15_000;
/** Tope de lo que se le devuelve al modelo de un resultado: protege el contexto y el costo. */
export const MAX_RESULT_CHARS = 4_000;
const MAX_TOOLS = 50;

type Fetch = typeof fetch;
type Conn = { url: string; token?: string | null; fetchImpl?: Fetch };

type Rpc = { jsonrpc: "2.0"; id?: number; method: string; params?: unknown };

/** Extrae la respuesta JSON-RPC con ese id, venga como JSON o como flujo SSE. */
export async function readRpcResponse(res: Response, id: number): Promise<Record<string, unknown>> {
  const type = res.headers.get("content-type") ?? "";
  const body = await res.text();
  const candidates: unknown[] = [];
  if (type.includes("text/event-stream")) {
    for (const block of body.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      try {
        candidates.push(JSON.parse(data));
      } catch {
        /* evento que no es JSON: se ignora */
      }
    }
  } else {
    try {
      const parsed = JSON.parse(body);
      candidates.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch {
      throw new McpError("El servidor respondió algo que no es JSON");
    }
  }
  const msg = candidates.find(
    (c): c is Record<string, unknown> => typeof c === "object" && c !== null && (c as { id?: unknown }).id === id
  );
  if (!msg) throw new McpError("El servidor no devolvió respuesta para la solicitud");
  const error = msg.error as { message?: unknown } | undefined;
  if (error) throw new McpError(`El servidor respondió con un error: ${String(error.message ?? "desconocido").slice(0, 200)}`);
  return msg;
}

async function post(conn: Conn, rpc: Rpc, session: { id: string | null }) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
  };
  if (conn.token) headers.authorization = `Bearer ${conn.token}`;
  if (session.id) headers["mcp-session-id"] = session.id;
  let res: Response;
  try {
    res = await (conn.fetchImpl ?? fetch)(conn.url, {
      method: "POST",
      headers,
      body: JSON.stringify(rpc),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") throw new McpError("El servidor tardó demasiado en responder");
    throw new McpError("No se pudo conectar con el servidor MCP");
  }
  if (res.status === 401 || res.status === 403) throw new McpError("El servidor rechazó el token (revisa la autenticación)");
  if (!res.ok && res.status !== 202) throw new McpError(`El servidor respondió HTTP ${res.status}`);
  const sid = res.headers.get("mcp-session-id");
  if (sid) session.id = sid;
  return res;
}

async function open(conn: Conn) {
  let u: URL;
  try {
    u = new URL(conn.url);
  } catch {
    throw new McpError("La URL del servidor no es válida");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new McpError("La URL debe empezar con http:// o https://");
  try {
    if (!conn.fetchImpl) await assertPublicHost(u.hostname);
  } catch (err) {
    if (err instanceof ExtractError) throw new McpError(err.message);
    throw err;
  }

  const session = { id: null as string | null };
  const init = await post(
    conn,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "sistema-omnicanal-multiagente", version: "1.0" } },
    },
    session
  );
  await readRpcResponse(init, 1);
  await post(conn, { jsonrpc: "2.0", method: "notifications/initialized" }, session).catch(() => null);
  return session;
}

export async function listTools(conn: Conn): Promise<McpTool[]> {
  const session = await open(conn);
  const res = await post(conn, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, session);
  const msg = await readRpcResponse(res, 2);
  const tools = (msg.result as { tools?: unknown } | undefined)?.tools;
  if (!Array.isArray(tools)) throw new McpError("El servidor no devolvió su lista de herramientas");
  return tools
    .filter((t): t is { name: string; description?: unknown; inputSchema?: unknown } => typeof t?.name === "string")
    .slice(0, MAX_TOOLS)
    .map((t) => ({
      name: t.name,
      description: typeof t.description === "string" ? t.description.slice(0, 400) : "",
      inputSchema: t.inputSchema ?? null,
    }));
}

/** Llama una herramienta y devuelve su resultado como texto (recortado). */
export async function callTool(conn: Conn, name: string, args: Record<string, unknown>): Promise<string> {
  const session = await open(conn);
  const res = await post(
    conn,
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args } },
    session
  );
  const msg = await readRpcResponse(res, 3);
  const result = msg.result as { content?: unknown; isError?: boolean } | undefined;
  const parts = Array.isArray(result?.content)
    ? (result!.content as { type?: string; text?: unknown }[])
        .map((c) => (c?.type === "text" && typeof c.text === "string" ? c.text : null))
        .filter((t): t is string => t !== null)
    : [];
  const text = parts.join("\n").trim();
  if (result?.isError) throw new McpError(`La herramienta devolvió un error: ${text.slice(0, 200) || "sin detalle"}`);
  if (!text) return "(la herramienta no devolvió texto)";
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n[…resultado recortado]` : text;
}
