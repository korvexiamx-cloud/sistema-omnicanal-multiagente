"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { cn } from "@/lib/utils";
import {
  HANDOFF_RULE_TEMPLATES,
  MAX_HANDOFF_RULES,
  MAX_RULE_PHRASES,
  parseHandoffRules,
  type HandoffRule,
} from "@/lib/handoff-rules";

/** Una regla en edición: las frases viajan como texto (una por línea) hasta guardarlas. */
type Draft = { id: string; name: string; phrasesText: string; message: string; enabled: boolean };

function toDraft(r: HandoffRule): Draft {
  return { id: r.id, name: r.name, phrasesText: r.phrases.join("\n"), message: r.message, enabled: r.enabled };
}

function phrasesOf(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\n|;/)) {
    const p = line.trim();
    if (p.length < 2 || seen.has(p.toLowerCase())) continue;
    seen.add(p.toLowerCase());
    out.push(p.slice(0, 120));
  }
  return out.slice(0, MAX_RULE_PHRASES);
}

/** Solo se guarda lo completo (nombre y al menos una frase); lo demás queda en pantalla sin perderse. */
function toRules(drafts: Draft[]): HandoffRule[] {
  return drafts
    .map((d) => ({ id: d.id, name: d.name.trim(), phrases: phrasesOf(d.phrasesText), message: d.message.trim(), enabled: d.enabled }))
    .filter((r) => r.name.length > 0 && r.phrases.length > 0);
}

function newId() {
  return `r_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * «Cuándo pasar a una persona»: frases del cliente que pasan la conversación a alguien del equipo. Las decide el CÓDIGO
 * antes de que conteste la IA (no dependen del modelo), son del negocio y sirven para cualquier giro.
 */
export function HandoffRulesCard() {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  // Contraída por defecto: el encabezado abre y cierra la lista.
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/agent/profile").catch(() => null);
    if (!res?.ok) return;
    const p = ((await res.json()) as { profile?: { handoffRules?: unknown } }).profile;
    setDrafts(parseHandoffRules(p?.handoffRules).map(toDraft));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const rules = drafts ? toRules(drafts) : null;
  const { status, retry } = useAutosave({
    value: rules,
    ready: rules !== null,
    save: async (v) => {
      if (!v) return true;
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ handoffRules: v }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
  });

  if (!drafts) return null;

  const patch = (id: string, change: Partial<Draft>) =>
    setDrafts(drafts.map((d) => (d.id === id ? { ...d, ...change } : d)));
  const remove = (id: string) => setDrafts(drafts.filter((d) => d.id !== id));
  const add = (base?: { name: string; phrases: string[]; message: string }) => {
    if (drafts.length >= MAX_HANDOFF_RULES) return;
    setDrafts([
      ...drafts,
      {
        id: newId(),
        name: base?.name ?? "",
        phrasesText: base ? base.phrases.join("\n") : "",
        message: base?.message ?? "",
        enabled: true,
      },
    ]);
  };
  const unusedTemplates = HANDOFF_RULE_TEMPLATES.filter((t) => !drafts.some((d) => d.name === t.name));
  const activeCount = drafts.filter((d) => d.enabled && d.name.trim() !== "" && phrasesOf(d.phrasesText).length > 0).length;

  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-6 text-left"
      >
        <span>
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold uppercase leading-snug tracking-tight">Cuándo pasar a una persona</span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-semibold",
                activeCount > 0 ? "bg-success-soft text-success-text" : "bg-muted text-text-2"
              )}
            >
              {activeCount === 0 ? "Sin reglas activas" : `${activeCount} ${activeCount === 1 ? "regla activa" : "reglas activas"}`}
            </span>
          </span>
        </span>
        <ChevronDown className={cn("mt-1 h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
      <CardContent className="space-y-4 px-6 pb-6">

        {drafts.length === 0 && (
          <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
            Aún no hay reglas. Agrega una o parte de una plantilla.
          </p>
        )}

        {drafts.map((d) => (
          <div key={d.id} className="space-y-3 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-[12rem] flex-1">
                <Label htmlFor={`hr-name-${d.id}`}>Nombre de la regla</Label>
                <Input
                  id={`hr-name-${d.id}`}
                  value={d.name}
                  maxLength={80}
                  placeholder="Ej. Quiere comprar"
                  onChange={(e) => patch(d.id, { name: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border-strong"
                  checked={d.enabled}
                  onChange={(e) => patch(d.id, { enabled: e.target.checked })}
                />
                Activa
              </label>
              <button
                type="button"
                onClick={() => remove(d.id)}
                className="text-sm text-muted-foreground underline-offset-2 hover:underline"
              >
                Quitar
              </button>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`hr-phr-${d.id}`}>Frases del cliente (una por línea)</Label>
              <Textarea
                id={`hr-phr-${d.id}`}
                rows={4}
                value={d.phrasesText}
                placeholder={"lo quiero\napartamelo\nquiero un descuento"}
                onChange={(e) => patch(d.id, { phrasesText: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`hr-msg-${d.id}`}>Aviso al cliente (opcional)</Label>
              <Textarea
                id={`hr-msg-${d.id}`}
                rows={2}
                maxLength={600}
                value={d.message}
                placeholder="Vacío = el aviso de siempre: «ahora te atiende una persona del equipo»."
                onChange={(e) => patch(d.id, { message: e.target.value })}
              />
            </div>
            {(d.name.trim() === "" || phrasesOf(d.phrasesText).length === 0) && (
              <p className="text-xs text-warning-text">Falta el nombre o al menos una frase: aún no se guarda.</p>
            )}
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={drafts.length >= MAX_HANDOFF_RULES}
            onClick={() => add()}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            Agregar regla
          </button>
          {unusedTemplates.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={drafts.length >= MAX_HANDOFF_RULES}
              onClick={() => add(t)}
              className="rounded-md border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted disabled:opacity-50"
            >
              + {t.name}
            </button>
          ))}
        </div>

        <div className="flex min-h-5 items-center gap-3">
          <SaveIndicator status={status} onRetry={retry} />
        </div>
      </CardContent>
      )}
    </Card>
  );
}
