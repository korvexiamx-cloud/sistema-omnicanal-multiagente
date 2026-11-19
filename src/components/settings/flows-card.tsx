"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { useAutomationOptions, withIds, type AutomationOptions } from "@/components/settings/automation-editors";
import { RunList, type Run } from "@/components/settings/runs-history";
import { FlowCanvas, StartNode, namesFrom } from "@/components/settings/flow-canvas";
import { describeTrigger, flowSentence } from "@/lib/automation-describe";
import {
  FLOW_TEMPLATES,
  FREQUENCIES,
  FREQUENCY_LABEL,
  TRIGGER_LABEL,
  flowIssues,
  type FlowCondition,
  type FlowFrequency,
  type FlowStep,
  type FlowTrigger,
  type FlowTriggerType,
} from "@/lib/automation-flows";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Flow = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: FlowTrigger;
  conditions: FlowCondition[];
  steps: FlowStep[];
  frequency: FlowFrequency;
  lastRunAt: string | null;
  runCount: number;
};

type Draft = {
  name: string;
  trigger: FlowTrigger;
  conditions: FlowCondition[];
  steps: FlowStep[];
  frequency: FlowFrequency;
};

function FlowItem({
  flow,
  options,
  runs,
  onChanged,
  onDeleted,
  defaultOpen,
}: {
  flow: Flow;
  options: AutomationOptions;
  runs: Run[];
  onChanged: (f: Flow) => void;
  onDeleted: () => void;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [enabled, setEnabled] = useState(flow.enabled);
  const [draft, setDraft] = useState<Draft>({
    name: flow.name,
    trigger: flow.trigger,
    conditions: flow.conditions,
    steps: withIds(flow.steps),
    frequency: flow.frequency,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const issues = useMemo(() => flowIssues(draft), [draft]);
  const names = useMemo(() => namesFrom(options), [options]);

  const { status, retry } = useAutosave<Draft>({
    value: draft,
    ready: true,
    save: async (v) => {
      const res = await fetch(`/api/automations/flows/${flow.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...v, name: v.name.trim() || undefined }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
    delay: 1200,
  });

  async function toggle() {
    setBusy(true);
    setError(null);
    const next = !enabled;
    const res = await fetch(`/api/automations/flows/${flow.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      // Se manda también lo que hay en pantalla: el autoguardado puede no haber salido todavía.
      body: JSON.stringify({ ...draft, name: draft.name.trim() || flow.name, enabled: next }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as { flow?: Flow; error?: { message?: string } } | null;
    if (!res?.ok || !body?.flow) {
      setError(body?.error?.message ?? "No se pudo cambiar el estado");
      return;
    }
    setEnabled(next);
    onChanged(body.flow);
  }

  async function remove() {
    if (!await confirmDialog(`¿Eliminar el flujo «${flow.name}»? Su historial también se borra.`)) return;
    const res = await fetch(`/api/automations/flows/${flow.id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) onDeleted();
    else setError("No se pudo eliminar");
  }

  const t = draft.trigger;
  const setTriggerType = (type: FlowTriggerType) => {
    const trigger: FlowTrigger =
      type === "no_reply" ? { type, hours: 24 } : type === "stage_changed" ? { type, stageId: undefined } : { type };
    setDraft({ ...draft, trigger });
  };

  return (
    <div className="rounded-lg border">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronDown className={`h-4 w-4 shrink-0 text-text-3 transition-transform ${open ? "rotate-180" : ""}`} />
          <span className="min-w-0">
            <span className="block truncate font-semibold uppercase">{draft.name || "Sin nombre"}</span>
            <span className="block truncate text-xs text-text-3">
              {describeTrigger(draft.trigger, names)} · {draft.steps.length} {draft.steps.length === 1 ? "paso" : "pasos"}
              {flow.runCount > 0 && ` · ${flow.runCount} ${flow.runCount === 1 ? "vez" : "veces"}`}
            </span>
          </span>
        </button>
        <Button
          type="button"
          size="sm"
          variant={enabled ? "default" : "outline"}
          disabled={busy || (!enabled && issues.length > 0)}
          title={!enabled && issues.length > 0 ? "Completa el flujo para encenderlo" : undefined}
          onClick={() => void toggle()}
        >
          {enabled ? "Encendido" : "Apagado"}
        </Button>
      </div>

      {open && (
        <div className="space-y-5 border-t p-3">
          <div className="space-y-1.5">
            <Label htmlFor={`flow-name-${flow.id}`}>Nombre</Label>
            <Input
              id={`flow-name-${flow.id}`}
              value={draft.name}
              maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>

          <p className="rounded-md bg-secondary/60 p-2.5 text-sm text-text-2">
            {flowSentence(draft.trigger, draft.conditions, draft.steps, names)}
          </p>

          <FlowCanvas
            start={
              <StartNode title="Cuándo arranca" subtitle="El disparador del flujo">
                <Select value={t.type} onChange={(e) => setTriggerType(e.target.value as FlowTriggerType)}>
                  {(Object.keys(TRIGGER_LABEL) as FlowTriggerType[]).map((k) => (
                    <option key={k} value={k}>
                      {TRIGGER_LABEL[k]}
                    </option>
                  ))}
                </Select>
                {t.type === "stage_changed" && (
                  <Select
                    value={t.stageId ?? ""}
                    onChange={(e) =>
                      setDraft({ ...draft, trigger: { type: "stage_changed", stageId: e.target.value || undefined } })
                    }
                  >
                    <option value="">A cualquier etapa</option>
                    {options.stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        A «{s.name}»
                      </option>
                    ))}
                  </Select>
                )}
                {t.type === "no_reply" && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm">
                      <span>Después de</span>
                      <Input
                        type="number"
                        min={1}
                        max={720}
                        value={t.hours}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            trigger: { type: "no_reply", hours: Math.min(720, Math.max(1, Number(e.target.value) || 1)) },
                          })
                        }
                        className="w-24"
                      />
                      <span>horas sin que conteste</span>
                    </div>
                    {t.hours >= 24 && (
                      <p className="text-xs text-text-3">
                        WhatsApp solo deja escribir texto libre dentro de las 24 h del último mensaje del cliente:
                        pasado ese tiempo el mensaje puede no salir (el historial lo dirá).
                      </p>
                    )}
                  </div>
                )}
              </StartNode>
            }
            filter={{ conditions: draft.conditions, onChange: (conditions) => setDraft({ ...draft, conditions }) }}
            steps={draft.steps}
            onChange={(steps) => setDraft({ ...draft, steps })}
            options={options}
            allowWait
            endLabel="Fin del flujo"
          />

          <section className="space-y-2">
            <h4 className="text-sm font-semibold uppercase">Cada cuánto puede correr</h4>
            <Select
              value={draft.frequency}
              onChange={(e) => setDraft({ ...draft, frequency: e.target.value as FlowFrequency })}
            >
              {FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {FREQUENCY_LABEL[f]}
                </option>
              ))}
            </Select>
          </section>

          {issues.length > 0 && (
            <ul className="space-y-0.5 rounded-md bg-warning-tint p-2.5 text-xs text-warning-text">
              {issues.map((i) => (
                <li key={i}>⚠ {i}</li>
              ))}
            </ul>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}

          <section className="space-y-2">
            <h4 className="text-sm font-semibold uppercase">Últimas corridas</h4>
            <RunList runs={runs.slice(0, 5)} empty="Todavía no ha corrido." />
          </section>

          <div className="flex items-center justify-between">
            <SaveIndicator status={status} onRetry={retry} />
            <Button type="button" size="sm" variant="outline" onClick={() => void remove()}>
              <Trash2 className="h-4 w-4" /> Eliminar flujo
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function FlowsCard() {
  const options = useAutomationOptions();
  const [flows, setFlows] = useState<Flow[] | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [chooser, setChooser] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justCreated, setJustCreated] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [f, r] = await Promise.all([
      fetch("/api/automations/flows").then((x) => (x.ok ? x.json() : null)).catch(() => null),
      fetch("/api/automations/runs?limit=60").then((x) => (x.ok ? x.json() : null)).catch(() => null),
    ]);
    setFlows((f?.flows as Flow[] | undefined) ?? []);
    setRuns(((r?.runs as Run[] | undefined) ?? []).filter((x) => x.kind === "flow"));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(templateId: string | null) {
    setError(null);
    const tpl = FLOW_TEMPLATES.find((t) => t.id === templateId);
    const body = tpl
      ? {
          name: tpl.name,
          trigger: tpl.trigger,
          conditions: tpl.conditions,
          steps: tpl.steps,
          frequency: tpl.frequency,
        }
      : {
          name: "Flujo nuevo",
          trigger: { type: "message_received" },
          conditions: [],
          steps: [],
          frequency: "always",
        };
    const res = await fetch("/api/automations/flows", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { flow?: Flow; error?: { message?: string } } | null;
    if (!res?.ok || !data?.flow) {
      setError(data?.error?.message ?? "No se pudo crear el flujo");
      return;
    }
    setChooser(false);
    setJustCreated(data.flow.id);
    setFlows((cur) => [...(cur ?? []), data.flow as Flow]);
  }

  return (
    <Card>
      <CardHeader>
          <CardTitle>Flujos</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
          {flows === null ? (
            <p className="text-sm text-text-3">Cargando…</p>
          ) : (
            <>
              {flows.length === 0 && !chooser && (
                <p className="text-sm text-text-3">Aún no tienes flujos. Empieza con uno de los ejemplos.</p>
              )}
              {flows.map((f) => (
                <FlowItem
                  key={f.id}
                  flow={f}
                  options={options}
                  runs={runs.filter((r) => r.flowId === f.id)}
                  defaultOpen={f.id === justCreated}
                  onChanged={(n) => setFlows((cur) => (cur ?? []).map((x) => (x.id === n.id ? n : x)))}
                  onDeleted={() => setFlows((cur) => (cur ?? []).filter((x) => x.id !== f.id))}
                />
              ))}

              {chooser ? (
                <div className="space-y-2 rounded-lg border bg-secondary/40 p-3">
                  <p className="text-sm font-semibold uppercase">Elige un punto de partida</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {FLOW_TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void create(t.id)}
                        className="rounded-md border bg-card p-3 text-left hover:border-foreground"
                      >
                        <span className="block text-sm font-semibold">{t.name}</span>
                        <span className="block text-xs text-text-3">{t.description}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => void create(null)}
                      className="rounded-md border border-dashed bg-card p-3 text-left hover:border-foreground"
                    >
                      <span className="block text-sm font-semibold uppercase">Empezar en blanco</span>
                      <span className="block text-xs text-text-3">Tú eliges cuándo arranca y qué hace.</span>
                    </button>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setChooser(false)}>
                    Cancelar
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" onClick={() => setChooser(true)}>
                  <Plus className="h-4 w-4" /> Nuevo flujo
                </Button>
              )}
              {error && <p className="text-sm text-destructive">{error}</p>}

            </>
          )}
      </CardContent>
    </Card>
  );
}
