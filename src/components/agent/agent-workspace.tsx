"use client";
import { OperatorText } from "@/components/operator-provider";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AgentClient } from "@/components/agent/agent-client";
import { ChannelBadge } from "@/components/channel-badge";
import { useCan } from "@/components/permissions-provider";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { CHANNEL_LABEL, CHANNEL_ORDER, type Channel } from "@/lib/channels";
import { cn } from "@/lib/utils";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type AgentSummary = { id: string; name: string; isPrimary: boolean; enabled: boolean; channels: string[] };
type Overview = { agents: AgentSummary[]; maxAgents: number; canCreate: boolean; channelAgent: Record<string, string> };

const COOKIE = "kx_agent";

function readCookie(): string | null {
  try {
    const m = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`));
    return m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : null;
  } catch {
    return null;
  }
}

function writeCookie(id: string) {
  try {
    document.cookie = `${COOKIE}=${encodeURIComponent(id)}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    /* sin cookies: se queda en el principal */
  }
}

/**
 * Agente de IA → Agente. Con UN agente (lo normal: el plan incluye 1) es exactamente la pantalla de siempre. Cuando el
 * plan permite más (el operador lo habilita en su panel de administración) aparece arriba el selector de agentes y la
 * asignación de canales: cada canal lo atiende UN agente; un agente puede atender varios canales.
 *
 * El agente elegido se guarda en una cookie (`kx_agent`) que leen las rutas del agente, así que todas las pestañas de
 * abajo (Comportamiento, Automatización, Probar agente…) editan el agente seleccionado sin cambiar nada más.
 */
export function AgentWorkspace() {
  const canManage = useCan("agent_catalog");
  const [ov, setOv] = useState<Overview | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  /** Giro con el que nace el agente nuevo: `null` = en blanco; `""` = base general; si no, el id del giro. */
  const [newGiro, setNewGiro] = useState<string | null>(null);
  // Giro del negocio (lo fija el administrador): el agente nuevo solo puede nacer con la base de ESE giro.
  const [orgGiro, setOrgGiro] = useState<{ id: string | null; label: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<Overview | null> => {
    const r = await fetch("/api/agents").catch(() => null);
    if (!r || !r.ok) return null;
    const data = (await r.json()) as Overview;
    setOv(data);
    return data;
  }, []);

  useEffect(() => {
    void load().then((data) => {
      if (!data) return;
      const saved = readCookie();
      const ok = saved && data.agents.some((a) => a.id === saved);
      const primary = data.agents.find((a) => a.isPrimary) ?? data.agents[0];
      const id = ok ? saved : (primary?.id ?? null);
      // Si la cookie apunta a un agente que ya no existe se vuelve al principal.
      if (id && id !== saved) writeCookie(id);
      setSelected(id);
    });
  }, [load]);

  function choose(id: string) {
    writeCookie(id);
    setSelected(id);
    setError(null);
  }

  // La lista de giros solo se pide al empezar a crear un agente.
  useEffect(() => {
    if (!creating || orgGiro) return;
    void fetch("/api/settings/business-type")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { businessType: string | null; types: { id: string; label: string }[] } | null) => {
        if (d) setOrgGiro({ id: d.businessType, label: d.types.find((t) => t.id === d.businessType)?.label ?? null });
      })
      .catch(() => null);
  }, [creating, orgGiro]);

  async function create() {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    const r = await fetch("/api/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(newGiro === null ? { name } : { name, giroId: orgGiro?.id ?? "" }),
    }).catch(() => null);
    setBusy(false);
    if (!r) return setError("Sin conexión con el servidor");
    const body = (await r.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
    if (!r.ok || !body?.id) return setError(body?.error?.message ?? "No se pudo crear el agente");
    setCreating(false);
    setNewName("");
    setNewGiro(null);
    await load();
    choose(body.id);
  }

  async function remove(a: AgentSummary) {
    if (!await confirmDialog(`¿Borrar el agente «${a.name}»? Sus canales vuelven al agente principal. No se puede deshacer.`)) return;
    setBusy(true);
    const r = await fetch(`/api/agents/${a.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) return setError("No se pudo borrar el agente");
    const data = await load();
    const primary = data?.agents.find((x) => x.isPrimary) ?? data?.agents[0];
    if (primary) choose(primary.id);
  }

  async function assign(channel: Channel, agentId: string) {
    setBusy(true);
    setError(null);
    const r = await fetch("/api/agents/channels", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel, agentId }),
    }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) return setError("No se pudo cambiar el agente del canal");
    await load();
  }

  // Un solo agente y el plan no permite más: la pantalla de siempre, sin nada extra.
  const multi = !!ov && (ov.agents.length > 1 || ov.maxAgents > 1);
  const current = ov?.agents.find((a) => a.id === selected) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {multi && ov && (
        <div className="shrink-0 space-y-3 border-b bg-subtle px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-3">Agentes</span>
            {ov.agents.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => choose(a.id)}
                aria-pressed={a.id === selected}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold transition-colors",
                  a.id === selected ? "border-brand bg-brand text-brand-fg" : "bg-card text-text-2 hover:bg-accent"
                )}
              >
                <span
                  className={cn("h-2 w-2 rounded-full", a.enabled ? "bg-success" : "bg-border-strong")}
                  aria-label={a.enabled ? "Encendido" : "Apagado"}
                />
                {a.name}
                {a.isPrimary && <span className="text-xs font-bold uppercase opacity-80">Principal</span>}
              </button>
            ))}
            {canManage &&
              (ov.canCreate ? (
                creating ? (
                  <span className="flex items-center gap-1.5">
                    <Input
                      autoFocus
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && void create()}
                      placeholder="Nombre del agente"
                      maxLength={60}
                      className="h-8 w-48"
                    />
                    <Select
                      className="h-8 w-56"
                      aria-label="Empezar con la base de un giro"
                      value={newGiro ?? "__blank"}
                      onChange={(e) => setNewGiro(e.target.value === "__blank" ? null : e.target.value)}
                    >
                      <option value="__blank">En blanco</option>
                      <option value="base">{orgGiro?.label ? `Base de ${orgGiro.label}` : "Base general"}</option>
                    </Select>
                    <Button size="sm" disabled={busy || !newName.trim()} onClick={() => void create()}>
                      Crear
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
                      Cancelar
                    </Button>
                  </span>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
                    <Plus className="h-4 w-4" /> Nuevo agente
                  </Button>
                )
              ) : (
                <span className="text-xs text-text-3">
                  Tu plan incluye {ov.maxAgents} agente{ov.maxAgents === 1 ? "" : "s"}<OperatorText text="; ya los usas. Pide a {operadorCorto} más." />
                </span>
              ))}
            <span className="ml-auto text-xs text-text-3">
              {ov.agents.length} de {ov.maxAgents} agente{ov.maxAgents === 1 ? "" : "s"}
            </span>
          </div>

          {ov.agents.length > 1 && (
            <CollapsibleSection
              title="¿Qué agente atiende cada canal?"
            >
              <ul className="divide-y rounded-md border bg-card">
                {CHANNEL_ORDER.map((c) => (
                  <li key={c} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <ChannelBadge channel={c} />
                      {CHANNEL_LABEL[c]}
                    </span>
                    <Select
                      className="h-8 w-56"
                      value={ov.channelAgent[c] ?? ""}
                      disabled={!canManage || busy}
                      aria-label={`Agente de ${CHANNEL_LABEL[c]}`}
                      onChange={(e) => void assign(c, e.target.value)}
                    >
                      {ov.agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                          {a.isPrimary ? " (principal)" : ""}
                        </option>
                      ))}
                    </Select>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-text-3">
                Un canal sin agente asignado lo atiende el principal. Lo que es de todo el negocio (modo staff, avisos al
                equipo, voz, conocimiento y catálogo) es compartido.
              </p>
            </CollapsibleSection>
          )}

          {current && !current.isPrimary && canManage && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-text-3">Estás editando «{current.name}».</span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove(current)}>
                <Trash2 className="h-4 w-4" /> Borrar este agente
              </Button>
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      )}
      <div className="min-h-0 flex-1 [&>*]:h-full">
        {/* `key`: al cambiar de agente toda la pantalla vuelve a pedir sus datos (perfil, automatización, prueba…). */}
        <AgentClient key={selected ?? "agente"} />
      </div>
    </div>
  );
}
