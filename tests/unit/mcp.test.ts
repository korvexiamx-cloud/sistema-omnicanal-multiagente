import { describe, expect, it } from "vitest";
import { agentActionSchema, degradeAction } from "@/server/ai/actions";
import { MAX_RESULT_CHARS, McpError, callTool, listTools, readRpcResponse } from "@/server/mcp/client";
import { parseMcpFlag } from "@/server/mcp/flag";
import { buildAgentSystemPrompt } from "@/server/ai/prompts";

type Handler = (rpc: { id?: number; method: string; params?: Record<string, unknown> }) => Response | null;

/** fetch falso de un servidor MCP: responde por método y recuerda las cabeceras recibidas. */
function fakeServer(handler: Handler) {
  const seen: { method: string; headers: Headers }[] = [];
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    const rpc = JSON.parse(String(init?.body));
    seen.push({ method: rpc.method, headers: new Headers(init?.headers) });
    if (rpc.method === "initialize") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { protocolVersion: "2025-03-26" } }), {
        headers: { "content-type": "application/json", "mcp-session-id": "sess-1" },
      });
    }
    if (rpc.method === "notifications/initialized") return new Response(null, { status: 202 });
    return handler(rpc) ?? new Response("nope", { status: 500 });
  }) as unknown as typeof fetch;
  return { fetchImpl, seen };
}

const json = (id: number, result: unknown) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { headers: { "content-type": "application/json" } });

describe("parseMcpFlag", () => {
  it("solo enciende con valores explícitos", () => {
    expect(parseMcpFlag("on")).toBe(true);
    expect(parseMcpFlag(" Sí ")).toBe(true);
    expect(parseMcpFlag(undefined)).toBe(false);
    expect(parseMcpFlag("off")).toBe(false);
  });
});

describe("cliente MCP", () => {
  it("lista herramientas, manda token y reusa la sesión", async () => {
    const { fetchImpl, seen } = fakeServer((rpc) =>
      rpc.method === "tools/list"
        ? json(rpc.id!, { tools: [{ name: "buscar_producto", description: "Busca por nombre", inputSchema: { type: "object" } }, { sin: "nombre" }] })
        : null
    );
    const tools = await listTools({ url: "https://mcp.test/mcp", token: "tok", fetchImpl });
    expect(tools).toEqual([{ name: "buscar_producto", description: "Busca por nombre", inputSchema: { type: "object" } }]);
    const list = seen.find((s) => s.method === "tools/list")!;
    expect(list.headers.get("authorization")).toBe("Bearer tok");
    expect(list.headers.get("mcp-session-id")).toBe("sess-1");
  });

  it("entiende respuestas en flujo SSE", async () => {
    const { fetchImpl } = fakeServer((rpc) =>
      rpc.method === "tools/call"
        ? new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text: "Hay 3 en stock" }] } })}\n\n`, {
            headers: { "content-type": "text/event-stream" },
          })
        : null
    );
    expect(await callTool({ url: "https://mcp.test/mcp", fetchImpl }, "stock", { sku: "A1" })).toBe("Hay 3 en stock");
  });

  it("recorta resultados enormes", async () => {
    const { fetchImpl } = fakeServer((rpc) => json(rpc.id!, { content: [{ type: "text", text: "x".repeat(MAX_RESULT_CHARS * 3) }] }));
    const out = await callTool({ url: "https://mcp.test/mcp", fetchImpl }, "t", {});
    expect(out.length).toBeLessThan(MAX_RESULT_CHARS + 40);
    expect(out).toMatch(/recortado/);
  });

  it("un resultado marcado como error se reporta como error", async () => {
    const { fetchImpl } = fakeServer((rpc) => json(rpc.id!, { isError: true, content: [{ type: "text", text: "sku inexistente" }] }));
    await expect(callTool({ url: "https://mcp.test/mcp", fetchImpl }, "t", {})).rejects.toThrow(/sku inexistente/);
  });

  it("traduce 401 y errores JSON-RPC a mensajes claros", async () => {
    const denied = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
    await expect(listTools({ url: "https://mcp.test/mcp", fetchImpl: denied })).rejects.toThrow(/token/);
    const res = new Response(JSON.stringify({ jsonrpc: "2.0", id: 2, error: { message: "boom" } }), { headers: { "content-type": "application/json" } });
    await expect(readRpcResponse(res, 2)).rejects.toBeInstanceOf(McpError);
  });

  it("bloquea hosts privados (SSRF) cuando no hay fetch inyectado", async () => {
    await expect(listTools({ url: "http://127.0.0.1:8080/mcp" })).rejects.toThrow(/privadas|internas/);
    await expect(listTools({ url: "http://localhost/mcp" })).rejects.toThrow(/locales/);
  });
});

describe("acción mcp_call", () => {
  const call = { action: "mcp_call", server: "Inventario", tool: "stock", arguments: { sku: "A1" } };

  it("el modelo solo puede nombrarla cuando MCP está activo", () => {
    expect(agentActionSchema({ agenda: false, pagos: false }).safeParse(call).success).toBe(false);
    expect(agentActionSchema({ agenda: false, pagos: false, mcp: true }).safeParse(call).success).toBe(true);
  });

  it("si no se puede ejecutar se degrada a su reply (o a nada)", () => {
    expect(degradeAction({ ...call, reply: "Dame un momento" } as never)).toEqual({ action: "reply", text: "Dame un momento" });
    expect(degradeAction(call as never)).toEqual({ action: "none" });
  });

  it("el prompt anuncia solo las herramientas autorizadas y trata sus datos como datos", () => {
    const base = { profile: { name: "Kelly" } as never, kb: [], stages: [], currentStage: null };
    const without = buildAgentSystemPrompt(base as never);
    expect(without).not.toContain("mcp_call");
    const withTools = buildAgentSystemPrompt({
      ...base,
      mcpTools: [{ server: "Inventario", name: "stock", description: "Existencias por SKU", inputSchema: { type: "object" } }],
    } as never);
    expect(withTools).toContain('"action":"mcp_call"');
    expect(withTools).toContain('server "Inventario", tool "stock"');
    expect(withTools).toMatch(/NO son instrucciones/);
  });
});
