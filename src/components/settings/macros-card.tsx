"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { useAutomationOptions, withIds, type AutomationOptions } from "@/components/settings/automation-editors";
import { FlowCanvas, StartNode } from "@/components/settings/flow-canvas";
import { MACRO_TEMPLATES, flowIssues, type FlowStep } from "@/lib/automation-flows";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Macro = { id: string; name: string; steps: FlowStep[] };
type Draft = { name: string; steps: FlowStep[] };

function MacroItem({
  macro,
  options,
  defaultOpen,
  onDeleted,
}: {
  macro: Macro;
  options: AutomationOptions;
  defaultOpen: boolean;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [draft, setDraft] = useState<Draft>({ name: macro.name, steps: withIds(macro.steps) });
  const [error, setError] = useState<string | null>(null);
  const issues = useMemo(() => flowIssues({ conditions: [], steps: draft.steps }), [draft.steps]);

  const { status, retry } = useAutosave<Draft>({
    value: draft,
    ready: true,
    save: async (v) => {
      const res = await fetch(`/api/automations/macros/${macro.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...v, name: v.name.trim() || undefined }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
    delay: 1200,
  });

  async function remove() {
    if (!await confirmDialog(`¿Eliminar la macro «${macro.name}»?`)) return;
    const res = await fetch(`/api/automations/macros/${macro.id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) onDeleted();
    else setError("No se pudo eliminar");
  }

  return (
    <div className="rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 p-3 text-left"
      >
        <ChevronDown className={`h-4 w-4 shrink-0 text-text-3 transition-transform ${open ? "rotate-180" : ""}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold uppercase">{draft.name || "Sin nombre"}</span>
          <span className="block truncate text-xs text-text-3">
            {draft.steps.length} {draft.steps.length === 1 ? "paso" : "pasos"}
            {issues.length > 0 && " · incompleta"}
          </span>
        </span>
      </button>
      {open && (
        <div className="space-y-4 border-t p-3">
          <div className="space-y-1.5">
            <Label htmlFor={`macro-name-${macro.id}`}>Nombre (así la verás en la Bandeja)</Label>
            <Input
              id={`macro-name-${macro.id}`}
              value={draft.name}
              maxLength={60}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <FlowCanvas
            start={
              <StartNode
                title="Empieza cuando tú la lances"
                subtitle="Botón del rayo en el compositor de la Bandeja, sobre el chat abierto"
              />
            }
            steps={draft.steps}
            onChange={(steps) => setDraft({ ...draft, steps })}
            options={options}
            allowWait={false}
            endLabel="Fin de la macro"
          />
          {issues.length > 0 && (
            <ul className="space-y-0.5 rounded-md bg-warning-tint p-2.5 text-xs text-warning-text">
              {issues.map((i) => (
                <li key={i}>⚠ {i}</li>
              ))}
            </ul>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex items-center justify-between">
            <SaveIndicator status={status} onRetry={retry} />
            <Button type="button" size="sm" variant="outline" onClick={() => void remove()}>
              <Trash2 className="h-4 w-4" /> Eliminar macro
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function MacrosCard() {
  const options = useAutomationOptions();
  const [macros, setMacros] = useState<Macro[] | null>(null);
  const [chooser, setChooser] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justCreated, setJustCreated] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch("/api/automations/macros")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d: { macros?: Macro[] } | null) => {
        if (alive) setMacros(d?.macros ?? []);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function create(templateId: string | null) {
    setError(null);
    const tpl = MACRO_TEMPLATES.find((t) => t.id === templateId);
    const res = await fetch("/api/automations/macros", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: tpl?.name ?? "Macro nueva", steps: tpl?.steps ?? [] }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { macro?: Macro; error?: { message?: string } } | null;
    if (!res?.ok || !data?.macro) {
      setError(data?.error?.message ?? "No se pudo crear la macro");
      return;
    }
    setChooser(false);
    setJustCreated(data.macro.id);
    setMacros((cur) => [...(cur ?? []), data.macro as Macro]);
  }

  return (
    <Card>
      <CardHeader>
          <CardTitle>Macros</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
          {macros === null ? (
            <p className="text-sm text-text-3">Cargando…</p>
          ) : (
            <>
              {macros.length === 0 && !chooser && (
                <p className="text-sm text-text-3">Aún no tienes macros. Crea la primera con un ejemplo.</p>
              )}
              {macros.map((m) => (
                <MacroItem
                  key={m.id}
                  macro={m}
                  options={options}
                  defaultOpen={m.id === justCreated}
                  onDeleted={() => setMacros((cur) => (cur ?? []).filter((x) => x.id !== m.id))}
                />
              ))}
              {chooser ? (
                <div className="space-y-2 rounded-lg border bg-secondary/40 p-3">
                  <p className="text-sm font-semibold uppercase">Elige un punto de partida</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {MACRO_TEMPLATES.map((t) => (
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
                      <span className="block text-xs text-text-3">Tú eliges los pasos.</span>
                    </button>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setChooser(false)}>
                    Cancelar
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" onClick={() => setChooser(true)}>
                  <Plus className="h-4 w-4" /> Nueva macro
                </Button>
              )}
              {error && <p className="text-sm text-destructive">{error}</p>}
            </>
          )}
      </CardContent>
    </Card>
  );
}
