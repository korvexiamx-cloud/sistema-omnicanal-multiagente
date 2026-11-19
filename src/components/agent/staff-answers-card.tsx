"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  parseStaffConfig,
  STAFF_TOPICS,
  topicEnabled,
  topicKeywords,
  topicTemplate,
  type StaffConfig,
  type StaffTopicDef,
} from "@/lib/staff-config";
import { StaffAccess } from "@/components/agent/staff-access";
import { cn } from "@/lib/utils";

/**
 * Modo staff por casillas: el negocio elige qué le puede preguntar su equipo al agente y qué contesta, sin escribir
 * un prompt. Cada consulta trae datos reales; el agente (modelo) solo entra, si el negocio lo deja, para lo que no
 * esté en esta lista.
 */
export function StaffAnswersCard() {
  const [config, setConfig] = useState<StaffConfig | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/agent/profile").catch(() => null);
    if (res?.ok) setConfig(parseStaffConfig(((await res.json()) as { profile?: { staffConfig?: unknown } }).profile?.staffConfig));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Autoguardado: cada cambio se guarda solo (sin botón).
  const { status, retry } = useAutosave({
    value: config,
    ready: config !== null,
    save: async (v) => {
      if (!v) return true;
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ staffConfig: v }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
  });

  if (!config) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  function patchTopic(id: StaffTopicDef["id"], patch: { enabled?: boolean; keywords?: string[]; template?: string }) {
    setConfig((c) => {
      if (!c) return c;
      const cur = c.topics[id] ?? { enabled: true };
      return { ...c, topics: { ...c.topics, [id]: { ...cur, ...patch } } };
    });
  }

  return (
    <CollapsibleSection
      title="Qué puede preguntar tu equipo"
      summary={`${STAFF_TOPICS.filter((d) => topicEnabled(config, d.id)).length} de ${STAFF_TOPICS.length} consultas activas`}
    >
      <div className="space-y-2">
        {STAFF_TOPICS.map((def) => (
          <TopicRow
            key={def.id}
            def={def}
            config={config}
            onChange={(patch) => patchTopic(def.id, patch)}
          />
        ))}
      </div>

      <StaffAccess config={config} onChange={setConfig} />

      <div className="space-y-1.5 border-t pt-3">
        <Label className="text-sm font-medium">Si preguntan otra cosa</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          {(
            [
              ["model", "Que el asistente intente contestar con los datos del negocio"],
              ["fixed", "Solo decirles qué pueden preguntar (sin asistente)"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className={cn(
                "flex flex-1 cursor-pointer items-start gap-2 rounded-md border p-2.5 text-sm",
                config.fallback === value ? "border-primary bg-primary/5" : "border-border-strong"
              )}
            >
              <input
                type="radio"
                name="staff-fallback"
                className="mt-0.5"
                checked={config.fallback === value}
                onChange={() => setConfig({ ...config, fallback: value })}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex h-4 items-center">
        <SaveIndicator status={status} onRetry={retry} />
      </div>
    </CollapsibleSection>
  );
}

function TopicRow({
  def,
  config,
  onChange,
}: {
  def: StaffTopicDef;
  config: StaffConfig;
  onChange: (patch: { enabled?: boolean; keywords?: string[]; template?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const enabled = topicEnabled(config, def.id);
  const field = "w-full rounded-md border border-border-strong bg-background px-3 py-2 text-sm";
  return (
    <div className="rounded-lg border">
      <div className="flex items-center gap-3 p-3">
        <input
          id={`staff-topic-${def.id}`}
          type="checkbox"
          checked={enabled}
          onChange={(e) => onChange({ enabled: e.target.checked })}
        />
        <label htmlFor={`staff-topic-${def.id}`} className="min-w-0 flex-1 cursor-pointer">
          <span className="block text-sm font-medium">{def.label}</span>
        </label>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={`Ajustar ${def.label}`}
          className="rounded p-1 text-text-3 hover:bg-muted"
        >
          <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t p-3">
          <div className="space-y-1">
            <Label htmlFor={`staff-kw-${def.id}`}>Se pide con estas palabras (separadas por coma)</Label>
            <input
              id={`staff-kw-${def.id}`}
              className={field}
              defaultValue={topicKeywords(config, def).join(", ")}
              onBlur={(e) =>
                onChange({
                  keywords: e.target.value
                    .split(",")
                    .map((k) => k.trim())
                    .filter(Boolean),
                })
              }
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`staff-tpl-${def.id}`}>Así contesta</Label>
            <Textarea
              id={`staff-tpl-${def.id}`}
              rows={3}
              className="resize-y"
              defaultValue={topicTemplate(config, def)}
              onBlur={(e) => onChange({ template: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Puedes usar: {def.variables.map((v) => `{${v}}`).join(", ")}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
