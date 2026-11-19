"use client";

import { cachedGet } from "@/lib/client-cache";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { HandoffRulesCard } from "@/components/agent/handoff-rules-card";
import type { AutomationForm } from "@/lib/agent-automation-text";
import { MAX_INACTIVITY_MINUTES, MAX_RETARGETING_HOURS } from "@/lib/followup-limits";
import { cn } from "@/lib/utils";

type Stage = { id: string; name: string };

/** Marca de dato faltante: nunca se rellena con una suposición. */
function MissingBadge({ children = "falta" }: { children?: React.ReactNode }) {
  return (
    <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-text">
      {children}
    </span>
  );
}

/** Lo guardado antes del tope de 24 h (p. ej. 26 horas) se lleva al máximo permitido, para que el guardado no falle. */
function withinLimits(f: AutomationForm): AutomationForm {
  return {
    ...f,
    retargetingDelayHours: Math.min(f.retargetingDelayHours, MAX_RETARGETING_HOURS),
    inactivityDelayMinutes: Math.min(f.inactivityDelayMinutes, MAX_INACTIVITY_MINUTES),
  };
}

const KIND_TITLE = { retargeting: "Retargeting", inactivity: "Seguimiento por inactividad" } as const;

/**
 * Seguimiento y traspaso: las reglas de seguimiento como una lista legible (cuándo se
 * envía, a quién, qué texto), editables una por una, con el mismo flujo que
 * Comportamiento. Todo se edita a mano y se guarda solo (autoguardado); ya no hay asistente.
 *
 * Los mensajes propios de cada etapa se siguen editando en la pestaña Etapas.
 */
export function AutomationTab({
  profile,
  onSave,
}: {
  profile: AutomationForm;
  onSave: (patch: Partial<AutomationForm>) => Promise<void>;
}) {
  const [form, setForm] = useState<AutomationForm>(() => withinLimits(profile));
  // Lo que llega de vuelta tras un autoguardado propio no pisa lo que se siga escribiendo.
  const skipSync = useRef(false);
  useEffect(() => {
    if (skipSync.current) {
      skipSync.current = false;
      return;
    }
    setForm(withinLimits(profile));
  }, [profile]);
  const { status, retry } = useAutosave({
    value: form,
    ready: true,
    delay: 1500,
    save: async (v) => {
      skipSync.current = true;
      await onSave(v);
      return true;
    },
  });
  const [stages, setStages] = useState<Stage[]>([]);
  useEffect(() => {
    void cachedGet("/api/pipeline/stages")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { stages: { id: string; name: string; kind: string; position: number }[] } | null) => {
        if (!data) return;
        setStages(
          data.stages
            .filter((st) => st.kind === "open")
            .sort((a, b) => a.position - b.position)
            .map((st) => ({ id: st.id, name: st.name }))
        );
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-5">
      <div className="space-y-4">
        <RuleBlock kind="retargeting" form={form} setForm={setForm} stages={stages} />
        <RuleBlock kind="inactivity" form={form} setForm={setForm} stages={stages} />
      </div>

      <HandoffRulesCard />

      <div className="flex min-h-5 items-center gap-3">
        <SaveIndicator status={status} onRetry={retry} />
      </div>
    </div>
  );
}

/* ───────────────────────── Regla de seguimiento ───────────────────────── */

function RuleBlock({
  kind,
  form,
  setForm,
  stages,
}: {
  kind: "retargeting" | "inactivity";
  form: AutomationForm;
  setForm: (f: AutomationForm) => void;
  stages: Stage[];
}) {
  const r = kind === "retargeting";
  const enabled = r ? form.retargetingEnabled : form.inactivityEnabled;
  const message = (r ? form.retargetingMessage : form.inactivityMessage) ?? "";
  const useAi = Boolean(r ? form.retargetingAi : form.inactivityAi);
  const stageIds = r ? form.retargetingStageIds : form.inactivityStageIds;
  const maxDelay = r ? MAX_RETARGETING_HOURS : MAX_INACTIVITY_MINUTES;
  // Contraída por defecto: el encabezado abre y cierra la regla.
  const [open, setOpen] = useState(false);
  // Un valor guardado antes del tope (p. ej. 26 horas) se muestra y se guarda ya con el máximo permitido.
  const delay = Math.min(r ? form.retargetingDelayHours : form.inactivityDelayMinutes, maxDelay);
  const id = `rule-${kind}`;
  const set = (patch: Partial<AutomationForm>) => setForm({ ...form, ...patch });
  const upd = <K extends string>(suffix: K, v: unknown) =>
    set({ [`${kind}${suffix}`]: v } as unknown as Partial<AutomationForm>);


  return (
    <div className="rounded-lg border border-border-strong bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-6 text-left"
      >
        <span className="min-w-0 space-y-3">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-semibold uppercase leading-snug tracking-tight">{KIND_TITLE[kind]}</span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-semibold",
            enabled ? "bg-success-soft text-success-text" : "bg-muted text-text-2"
          )}
        >
          {enabled ? "Activa" : "Apagada"}
        </span>
        {enabled && !message.trim() && <MissingBadge>falta el mensaje</MissingBadge>}
      </span>
        </span>
        <ChevronDown className={cn("mt-1 h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
      <div className="space-y-3 px-6 pb-6">

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-border-strong"
          checked={enabled}
          onChange={(e) => upd("Enabled", e.target.checked)}
        />
        Activar {r ? "retargeting" : "seguimiento por inactividad"}
      </label>

      {enabled && (
        <>
          <Filters
            idPrefix={id}
            stages={stages}
            stageIds={stageIds}
            onStageIds={(v) => upd("StageIds", v)}
          />
          <div className="flex flex-wrap gap-4">
            <div className="w-40 space-y-1.5">
              <Label htmlFor={`${id}-delay`}>{r ? "Esperar (horas)" : "Esperar (minutos)"}</Label>
              <Input
                id={`${id}-delay`}
                type="number"
                min={1}
                max={maxDelay}
                value={delay}
                onChange={(e) => {
                  const v = Math.min(Math.max(Math.trunc(Number(e.target.value)) || 1, 1), maxDelay);
                  set(r ? { retargetingDelayHours: v } : { inactivityDelayMinutes: v });
                }}
              />
            </div>
            <p className="self-end pb-2 text-xs text-text-3">
              {r ? "Se manda 1 solo mensaje por racha de silencio." : "Se manda 1 solo recordatorio por racha de silencio, para no caer en spam."}
            </p>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Cómo se escribe el mensaje</legend>
            <div className="flex flex-col gap-2 sm:flex-row">
              {(
                [
                  [false, "Texto fijo", "Se manda exactamente el mensaje de abajo. Funciona aunque no haya IA conectada."],
                  [true, "Con IA", "La IA lo reescribe según lo último que hablaron; el mensaje de abajo es la guía."],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={label}
                  className={cn(
                    "flex flex-1 cursor-pointer items-start gap-2 rounded-md border p-2.5 text-sm",
                    useAi === value ? "border-primary bg-primary/5" : "border-border-strong"
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-mode`}
                    className="mt-0.5"
                    checked={useAi === value}
                    onChange={() => upd("Ai", value)}
                  />
                  <span>
                    <span className="block font-medium">{label}</span>
                    <span className="block text-xs text-text-3">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="text-xs text-text-3">
              Quien dijo «no me escriban» o «lo estoy evaluando» nunca recibe seguimientos, con cualquiera de las dos.
            </p>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-msg`}>Mensaje</Label>
            <Textarea
              id={`${id}-msg`}
              rows={2}
              placeholder={r ? "p. ej. ¿Seguimos con tu pedido? Aquí ando si se te ofrece algo." : "p. ej. ¿Sigues ahí? Con gusto te sigo ayudando."}
              value={message}
              onChange={(e) => upd("Message", e.target.value)}
            />
          </div>
        </>
      )}
      </div>
      )}
    </div>
  );
}

/** Cuándo SÍ mandar un seguimiento: solo en las etapas abiertas elegidas (con atención humana nunca se manda). */
function Filters({
  idPrefix,
  stages,
  stageIds,
  onStageIds,
}: {
  idPrefix: string;
  stages: Stage[];
  stageIds: string[] | null;
  onStageIds: (v: string[] | null) => void;
}) {
  const allStages = stageIds === null;
  const selected = new Set(stageIds ?? stages.map((st) => st.id));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    onStageIds(stages.every((st) => next.has(st.id)) ? null : [...next]);
  };
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <p className="text-sm text-muted-foreground">
        Nunca se envía mientras la conversación está con atención humana (o con la IA apagada en ella).
      </p>
      <div className="space-y-1.5">
        <Label>Etapas del pipeline donde se envía</Label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-border-strong"
            checked={allStages}
            onChange={(e) => onStageIds(e.target.checked ? null : [])}
          />
          Todas las etapas abiertas
        </label>
        {!allStages && (
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 pl-6">
            {stages.map((st) => (
              <label key={st.id} htmlFor={`${idPrefix}-stage-${st.id}`} className="flex items-center gap-2 text-sm">
                <input
                  id={`${idPrefix}-stage-${st.id}`}
                  type="checkbox"
                  className="h-4 w-4 rounded border-border-strong"
                  checked={selected.has(st.id)}
                  onChange={(e) => toggle(st.id, e.target.checked)}
                />
                {st.name}
              </label>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">Las etapas ganadas y perdidas nunca reciben seguimiento.</p>
      </div>
    </div>
  );
}
