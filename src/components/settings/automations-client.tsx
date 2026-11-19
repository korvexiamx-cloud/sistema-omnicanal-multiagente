"use client";
import { OperatorText } from "@/components/operator-provider";

import { useCallback, useEffect, useState } from "react";
import { Webhook } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { McpServersCard } from "@/components/settings/mcp-servers-card";
import { FlowsCard } from "@/components/settings/flows-card";
import { MacrosCard } from "@/components/settings/macros-card";
import { RunsHistory } from "@/components/settings/runs-history";
import { cn } from "@/lib/utils";

type WebhookInfo = {
  url: string;
  secretLast4: string;
  events: string[];
  enabled: boolean;
  lastDeliveryAt: string | null;
  lastStatus: number | null;
  lastError: string | null;
} | null;

const EVENT_LABELS: Record<string, string> = {
  "message.received": "Mensaje entrante de un cliente",
  "message.sent": "Mensaje enviado (IA o equipo)",
  "contact.created": "Contacto nuevo",
  "conversation.handoff": "La IA pasó la conversación a un humano",
  "lead.stage_changed": "Un lead cambió de etapa del pipeline",
  "booking.created": "Cita agendada",
};

const API_ENDPOINTS: Array<[string, string, string]> = [
  ["GET", "/api/bot/context", "Historial y datos del contacto"],
  ["POST", "/api/bot/messages", "Enviar un mensaje por el CRM"],
  ["POST", "/api/bot/handoff", "Pasar la conversación a un humano"],
  ["POST", "/api/bot/ficha", "Actualizar la ficha del contacto"],
  ["POST", "/api/bot/typing", "Mostrar «escribiendo…»"],
];

type Tab = "flujos" | "macros" | "n8n" | "mcp" | "historial";

const TABS: { id: Tab; label: string }[] = [
  { id: "flujos", label: "Flujos" },
  { id: "macros", label: "Macros" },
  { id: "n8n", label: "n8n y API" },
  { id: "mcp", label: "Servidores MCP" },
  { id: "historial", label: "Historial" },
];

export function AutomationsClient() {
  const [tab, setTab] = useState<Tab>("flujos");
  const [events, setEvents] = useState<string[]>([]);
  const [webhook, setWebhook] = useState<WebhookInfo>(null);
  const [url, setUrl] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/automations").catch(() => null);
    setLoading(false);
    if (!res?.ok) return;
    const data = (await res.json()) as { events: string[]; webhook: WebhookInfo };
    setEvents(data.events);
    setWebhook(data.webhook);
    if (data.webhook) {
      setUrl(data.webhook.url);
      setSelected(data.webhook.events);
      setEnabled(data.webhook.enabled);
    } else {
      setSelected(data.events);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function save(regenerateSecret = false) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/settings/automations", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url, events: selected, enabled, regenerateSecret }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setError(body?.error?.message ?? "No se pudo guardar");
      return;
    }
    const body = (await res.json()) as { secret?: string };
    if (body.secret) setSecret(body.secret);
    setNotice("Guardado");
    await refetch();
  }

  async function sendTest() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/settings/automations/test", { method: "POST" }).catch(
      () => null
    );
    setBusy(false);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      setError(body?.error?.message ?? "No se pudo enviar la prueba");
    } else if (body?.error) {
      setError(`n8n respondió con error: ${body.error}`);
    } else {
      setNotice(`Prueba enviada — n8n respondió ${body.status}`);
    }
    await refetch();
  }

  async function remove() {
    setBusy(true);
    await fetch("/api/settings/automations", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    setSecret(null);
    setUrl("");
    setWebhook(null);
    await refetch();
  }

  function toggle(ev: string) {
    setSelected((s) => (s.includes(ev) ? s.filter((x) => x !== ev) : [...s, ev]));
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  return (
    <div className="mx-auto flex w-full flex-col">
      <div
        className="flex items-center gap-1 overflow-x-auto border-b px-4 sm:px-6"
        role="tablist"
        aria-label="Tipos de automatización"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "shrink-0 border-b-2 px-3 py-2.5 text-sm font-semibold uppercase transition-colors",
              tab === t.id ? "border-brand text-brand-text" : "border-transparent text-text-2 hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="space-y-6 p-4 sm:p-6">
      {tab === "flujos" && <FlowsCard />}
      {tab === "macros" && <MacrosCard />}
      {tab === "historial" && <RunsHistory />}
      {tab === "n8n" && !loading && (
      <>
      <CollapsibleCard
        title="CRM → n8n (webhook de salida)"
        defaultOpen={!!webhook}
        description={
          <>
            En n8n crea un nodo <b>Webhook</b> (método POST), copia su URL de
            producción y pégala aquí. Cada evento llega como JSON firmado con
            HMAC-SHA256 en el header <code>X-Webhook-Signature</code>{" "}
            (<code>sha256=HMAC(secreto, timestamp + &quot;.&quot; + cuerpo)</code>).
          </>
        }
      >
          <div className="space-y-1.5">
            <Label htmlFor="wh-url">URL del webhook de n8n</Label>
            <Input
              id="wh-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://n8n.tudominio.com/webhook/..."
              autoComplete="off"
            />
          </div>
          <div className="space-y-2">
            <Label>Eventos a enviar</Label>
            {events.map((ev) => (
              <label key={ev} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selected.includes(ev)}
                  onChange={() => toggle(ev)}
                />
                <code>{ev}</code> — {EVENT_LABELS[ev] ?? ev}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            Envío activo
          </label>

          {secret && (
            <div className="rounded-sm border p-3 text-sm">
              <p className="mb-1 font-semibold">
                Secreto de firma (cópialo ahora, no se vuelve a mostrar):
              </p>
              <code className="break-all">{secret}</code>
            </div>
          )}
          {webhook && !secret && (
            <p className="text-sm text-muted-foreground">
              Secreto: ····{webhook.secretLast4}
            </p>
          )}
          {webhook?.lastDeliveryAt && (
            <p className="text-sm text-muted-foreground">
              Último envío: {new Date(webhook.lastDeliveryAt).toLocaleString()} —{" "}
              {webhook.lastError ?? `OK (${webhook.lastStatus})`}
            </p>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          {notice && <p className="text-sm">{notice}</p>}

          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !url.trim()} onClick={() => save(false)}>
              <Webhook className="h-4 w-4" />
              {webhook ? "Guardar cambios" : "Conectar webhook"}
            </Button>
            {webhook && (
              <>
                <Button variant="outline" disabled={busy} onClick={sendTest}>
                  Enviar prueba
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => save(true)}>
                  Regenerar secreto
                </Button>
                <Button variant="outline" disabled={busy} onClick={remove}>
                  Desconectar
                </Button>
              </>
            )}
          </div>
      </CollapsibleCard>

      <CollapsibleCard
        title="n8n → CRM (API)"
        description={
          <>
            Desde n8n usa nodos <b>HTTP Request</b> con el header <code>X-API-Key</code>. <OperatorText text="La llave la entrega {operadorCorto} (es de la instancia y se liga a un solo negocio): pídela por el chat de Soporte. Base:" />{" "}
            <code>{origin}</code>
          </>
        }
      >
        <div className="space-y-1 text-sm">
          {API_ENDPOINTS.map(([method, path, desc]) => (
            <p key={path}>
              <code>
                {method} {path}
              </code>{" "}
              — {desc}
            </p>
          ))}
          <p className="pt-2 text-muted-foreground">
            Flujo típico: Webhook (mensaje entrante) → procesar con tu lógica →
            HTTP Request a <code>/api/bot/messages</code> con el{" "}
            <code>conversationId</code> recibido.
          </p>
        </div>
      </CollapsibleCard>

      </>
      )}
      {tab === "mcp" && <McpServersCard />}
      </div>
    </div>
  );
}
