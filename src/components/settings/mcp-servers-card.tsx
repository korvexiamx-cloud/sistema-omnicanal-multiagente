"use client";

import { useCallback, useEffect, useState } from "react";
import { Plug, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Server = {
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

/**
 * Servidores MCP que el agente puede consultar (inventario, pedidos, un CRM
 * externo…). Solo existe si la instancia encendió la bandera `MCP`: sin ella
 * la API responde 404 y esta tarjeta no se dibuja.
 */
export function McpServersCard() {
  const [available, setAvailable] = useState(false);
  const [servers, setServers] = useState<Server[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/mcp").catch(() => null);
    if (!res?.ok) return;
    setAvailable(true);
    setServers((await res.json()).servers ?? []);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function call(key: string, url: string, init: RequestInit, fallback: string): Promise<boolean> {
    setBusy(key);
    setError(null);
    const res = await fetch(url, {
      ...init,
      headers: { "content-type": "application/json" },
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setError(body?.error?.message ?? fallback);
      return false;
    }
    await refetch();
    return true;
  }

  async function add() {
    const ok = await call(
      "add",
      "/api/settings/mcp",
      { method: "POST", body: JSON.stringify({ name, url, token: token || undefined }) },
      "No se pudo agregar el servidor"
    );
    if (ok) {
      setName("");
      setUrl("");
      setToken("");
    }
  }

  function toggleTool(s: Server, tool: string, on: boolean) {
    const next = on ? [...s.allowedTools, tool] : s.allowedTools.filter((t) => t !== tool);
    void call(`tools-${s.id}`, `/api/settings/mcp/${s.id}`, { method: "PATCH", body: JSON.stringify({ allowedTools: next }) }, "No se pudo guardar");
  }

  if (!available) return null;

  return (
    <CollapsibleCard
      title="Servidores MCP (herramientas del agente)"
      defaultOpen={servers.length > 0}
      description={
        <>
          Conecta un servidor <b>MCP</b> para que el agente consulte datos de tus sistemas (inventario,
          pedidos, otro CRM…) cuando un cliente los pida. El agente <b>solo usa las herramientas que tú
          marques</b> aquí; el token se guarda cifrado.
        </>
      }
    >
      {servers.length === 0 && (
        <p className="text-sm text-muted-foreground">Aún no hay servidores conectados.</p>
      )}

      {servers.map((s) => (
        <div key={s.id} className="space-y-3 rounded-md border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-semibold">
                {s.name}
                <Badge variant={s.lastError ? "warning" : "secondary"}>
                  {s.lastError ? "Con problemas" : `${s.tools.length} herramienta${s.tools.length === 1 ? "" : "s"}`}
                </Badge>
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {s.url}
                {s.hasToken ? " · con token" : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={s.enabled}
                  onChange={(e) =>
                    void call(`en-${s.id}`, `/api/settings/mcp/${s.id}`, { method: "PATCH", body: JSON.stringify({ enabled: e.target.checked }) }, "No se pudo guardar")
                  }
                />
                Activo
              </label>
              <Button
                variant="outline"
                size="sm"
                disabled={busy === `test-${s.id}`}
                onClick={() => void call(`test-${s.id}`, `/api/settings/mcp/${s.id}/test`, { method: "POST" }, "No se pudo consultar el servidor")}
              >
                <RefreshCw className="h-3.5 w-3.5" /> {busy === `test-${s.id}` ? "Consultando…" : "Probar conexión"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Eliminar ${s.name}`}
                disabled={busy === `del-${s.id}`}
                onClick={async () => {
                  if (await confirmDialog(`¿Quitar el servidor «${s.name}»? El agente dejará de usarlo.`)) {
                    void call(`del-${s.id}`, `/api/settings/mcp/${s.id}`, { method: "DELETE" }, "No se pudo eliminar");
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {s.lastError && <p className="text-xs text-destructive">{s.lastError}</p>}

          {s.tools.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                Herramientas que el agente puede usar (ninguna viene marcada):
              </p>
              {s.tools.map((t) => (
                <label key={t.name} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={s.allowedTools.includes(t.name)}
                    onChange={(e) => toggleTool(s, t.name, e.target.checked)}
                  />
                  <span>
                    <code>{t.name}</code>
                    {t.description && <span className="block text-xs text-muted-foreground">{t.description}</span>}
                  </span>
                </label>
              ))}
              <p className="text-xs text-muted-foreground">
                Marca solo herramientas de <b>consulta</b>. Si una herramienta cambia datos (crear pedidos,
                borrar, cobrar), el agente podría ejecutarla por una conversación con un cliente.
              </p>
            </div>
          )}
        </div>
      ))}

      <div className="space-y-3 rounded-md border border-dashed p-3">
        <p className="text-sm font-medium">Agregar servidor</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="mcp-name">Nombre</Label>
            <Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Inventario" maxLength={40} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mcp-token">Token (opcional)</Label>
            <Input id="mcp-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Bearer token" autoComplete="off" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mcp-url">URL del servidor (HTTP)</Label>
          <Input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.tudominio.com/mcp" autoComplete="off" />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button disabled={busy === "add" || !name.trim() || !url.trim()} onClick={() => void add()}>
          <Plug className="h-4 w-4" /> {busy === "add" ? "Conectando…" : "Conectar y leer herramientas"}
        </Button>
      </div>
    </CollapsibleCard>
  );
}
