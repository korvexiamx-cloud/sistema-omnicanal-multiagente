"use client";

import { CHANNEL_LABEL } from "@/lib/channels";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CHANNELS,
  CONDITION_LABEL,
  PRIORITIES,
  VARIABLES,
  type ActionStep,
  type FlowCondition,
  type FlowStep,
  type FlowStepType,
} from "@/lib/automation-flows";

/** Editores compartidos por Macros y Flujos: la lista de pasos y la de condiciones. Todo con lo que ya hay en el negocio. */

export type AutomationOptions = {
  tags: { id: string; name: string }[];
  stages: { id: string; name: string; kind: "open" | "won" | "lost" }[];
  catalog: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  profiles: { userId: string; name: string }[];
  members: { userId: string; name: string }[];
};

const EMPTY_OPTIONS: AutomationOptions = { tags: [], stages: [], catalog: [], locations: [], profiles: [], members: [] };

let optionsCache: Promise<AutomationOptions> | null = null;

/** Una sola carga por pantalla. */
export function useAutomationOptions(): AutomationOptions {
  const [opts, setOpts] = useState<AutomationOptions>(EMPTY_OPTIONS);
  useEffect(() => {
    let alive = true;
    optionsCache ??= fetch("/api/automations/options")
      .then((r) => (r.ok ? (r.json() as Promise<AutomationOptions>) : EMPTY_OPTIONS))
      .catch(() => EMPTY_OPTIONS);
    void optionsCache.then((o) => {
      if (alive) setOpts(o);
    });
    return () => {
      alive = false;
    };
  }, []);
  return opts;
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function withIds(steps: FlowStep[]): FlowStep[] {
  return steps.map((s) => {
    const id = s.id ?? uid();
    return s.type === "branch" ? { ...s, id, then: withIds(s.then), else: withIds(s.else) } : { ...s, id };
  });
}

export function defaultStep(type: FlowStepType): FlowStep {
  const id = uid();
  switch (type) {
    case "send_text":
      return { id, type, text: "" };
    case "send_catalog":
      return { id, type, itemId: "", note: "" };
    case "send_location":
      return { id, type, locationId: "" };
    case "send_profile":
      return { id, type, userId: "" };
    case "add_tag":
    case "remove_tag":
      return { id, type, tagId: "" };
    case "move_stage":
      return { id, type, stageId: "" };
    case "assign":
      return { id, type, userId: "" };
    case "create_task":
      return { id, type, title: "", priority: "media", assignTo: "conversation", dueInHours: 24 };
    case "set_ai":
      return { id, type, enabled: false };
    case "notify_owner":
      return { id, type, text: "" };
    case "wait":
      return { id, type, minutes: 60 };
    case "only_if":
      return { id, type, conditions: [{ type: "customer_replied", not: true }] };
    case "branch":
      return { id, type, conditions: [{ type: "text_contains", words: [] }], then: [], else: [] };
  }
}

export function defaultCondition(type: FlowCondition["type"]): FlowCondition {
  switch (type) {
    case "text_contains":
      return { type, words: [] };
    case "channel_is":
      return { type, channels: [] };
    case "stage_is":
      return { type, stageIds: [] };
    case "has_tag":
      return { type, tagId: "" };
    case "schedule":
      return { type, days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00" };
    case "first_message":
    case "ai_enabled":
    case "assigned":
    case "customer_replied":
      return { type };
  }
}

const PRIORITY_LABEL: Record<(typeof PRIORITIES)[number], string> = {
  baja: "Baja",
  media: "Media",
  alta: "Alta",
  urgente: "Urgente",
};
const DAYS = [
  [1, "L"],
  [2, "M"],
  [3, "M"],
  [4, "J"],
  [5, "V"],
  [6, "S"],
  [0, "D"],
] as const;
const DAY_NAME = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function Pick({
  value,
  onChange,
  options,
  empty,
  none,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { id: string; name: string }[];
  empty: string;
  none?: string;
}) {
  const known = options.some((o) => o.id === value);
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{none ?? (options.length === 0 ? empty : "Elige…")}</option>
      {/* Lo elegido que ya no existe se ve, para poder cambiarlo. */}
      {value && !known && <option value={value}>(ya no existe)</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </Select>
  );
}

function NotToggle({ not, onChange }: { not?: boolean; onChange: (not: boolean) => void }) {
  return (
    <Select value={not ? "no" : "si"} onChange={(e) => onChange(e.target.value === "no")} className="w-36">
      <option value="si">Se cumple</option>
      <option value="no">NO se cumple</option>
    </Select>
  );
}

/** «60 min» ↔ número + unidad. */
function WaitEditor({ minutes, onChange }: { minutes: number; onChange: (m: number) => void }) {
  const unit = minutes % 1440 === 0 ? 1440 : minutes % 60 === 0 ? 60 : 1;
  const amount = Math.round(minutes / unit);
  return (
    <div className="flex items-center gap-2">
      <Input
        type="number"
        min={1}
        value={amount}
        onChange={(e) => onChange(Math.max(1, Number(e.target.value) || 1) * unit)}
        className="w-24"
      />
      <Select value={String(unit)} onChange={(e) => onChange(amount * Number(e.target.value))} className="w-32">
        <option value="1">minutos</option>
        <option value="60">horas</option>
        <option value="1440">días</option>
      </Select>
    </div>
  );
}

export function ConditionsEditor({
  conditions,
  onChange,
  options,
}: {
  conditions: FlowCondition[];
  onChange: (c: FlowCondition[]) => void;
  options: AutomationOptions;
}) {
  const update = (i: number, c: FlowCondition) => onChange(conditions.map((x, k) => (k === i ? c : x)));
  return (
    <div className="space-y-2">
      {conditions.map((c, i) => (
        <div key={i} className="space-y-2 rounded-md border bg-background p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={c.type}
              onChange={(e) => update(i, defaultCondition(e.target.value as FlowCondition["type"]))}
              className="min-w-0 flex-1"
            >
              {(Object.keys(CONDITION_LABEL) as FlowCondition["type"][]).map((t) => (
                <option key={t} value={t}>
                  {CONDITION_LABEL[t]}
                </option>
              ))}
            </Select>
            <NotToggle not={c.not} onChange={(not) => update(i, { ...c, not })} />
            <button
              type="button"
              aria-label="Quitar condición"
              onClick={() => onChange(conditions.filter((_, k) => k !== i))}
              className="rounded p-1.5 text-text-3 hover:bg-secondary hover:text-foreground"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <ConditionParams c={c} onChange={(n) => update(i, n)} options={options} />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...conditions, defaultCondition("text_contains")])}
        className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline"
      >
        <Plus className="h-4 w-4" /> Agregar condición
      </button>
    </div>
  );
}

function ConditionParams({
  c,
  onChange,
  options,
}: {
  c: FlowCondition;
  onChange: (c: FlowCondition) => void;
  options: AutomationOptions;
}) {
  switch (c.type) {
    case "text_contains":
      return (
        <WordsInput words={c.words} onChange={(words) => onChange({ ...c, words })} />
      );
    case "channel_is":
      return (
        <div className="flex flex-wrap gap-3 text-sm">
          {CHANNELS.map((ch) => (
            <label key={ch} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={c.channels.includes(ch)}
                onChange={(e) =>
                  onChange({ ...c, channels: e.target.checked ? [...c.channels, ch] : c.channels.filter((x) => x !== ch) })
                }
              />
              {CHANNEL_LABEL[ch]}
            </label>
          ))}
        </div>
      );
    case "stage_is":
      return (
        <div className="flex flex-wrap gap-3 text-sm">
          {options.stages.map((s) => (
            <label key={s.id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={c.stageIds.includes(s.id)}
                onChange={(e) =>
                  onChange({
                    ...c,
                    stageIds: e.target.checked ? [...c.stageIds, s.id] : c.stageIds.filter((x) => x !== s.id),
                  })
                }
              />
              {s.name}
            </label>
          ))}
        </div>
      );
    case "has_tag":
      return (
        <Pick
          value={c.tagId}
          onChange={(tagId) => onChange({ ...c, tagId })}
          options={options.tags}
          empty="Aún no hay etiquetas (créalas en Comercial → Etiquetas)"
        />
      );
    case "schedule":
      return (
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map(([d, label]) => (
              <button
                key={d}
                type="button"
                title={DAY_NAME[d]}
                aria-pressed={c.days.includes(d)}
                onClick={() =>
                  onChange({ ...c, days: c.days.includes(d) ? c.days.filter((x) => x !== d) : [...c.days, d] })
                }
                className={`h-8 w-8 rounded-full border text-xs font-semibold ${
                  c.days.includes(d) ? "border-brand bg-brand text-brand-fg" : "text-text-2 hover:bg-secondary"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-text-3">de</span>
            <Input type="time" value={c.from} onChange={(e) => onChange({ ...c, from: e.target.value })} className="w-32" />
            <span className="text-text-3">a</span>
            <Input type="time" value={c.to} onChange={(e) => onChange({ ...c, to: e.target.value })} className="w-32" />
          </div>
          <p className="text-xs text-text-3">Con la zona horaria de tu negocio (Ajustes → Agenda).</p>
        </div>
      );
    default:
      return null;
  }
}

/** Palabras separadas por coma; se edita como texto y se guarda como lista. */
function WordsInput({ words, onChange }: { words: string[]; onChange: (w: string[]) => void }) {
  const [raw, setRaw] = useState(words.join(", "));
  return (
    <div className="space-y-1">
      <Input
        value={raw}
        placeholder="precio, costo, cotizar"
        onChange={(e) => {
          setRaw(e.target.value);
          onChange(
            e.target.value
              .split(",")
              .map((w) => w.trim())
              .filter(Boolean)
          );
        }}
      />
      <p className="text-xs text-text-3">Separadas por coma. Da igual si llevan acento o mayúsculas.</p>
    </div>
  );
}

/** Los campos de UN paso (el lienzo pinta la tarjeta; aquí solo lo que se edita). */
export function StepParams({
  step,
  onChange,
  options,
}: {
  step: ActionStep;
  onChange: (s: ActionStep) => void;
  options: AutomationOptions;
}) {
  switch (step.type) {
    case "send_text":
      return (
        <div className="space-y-1.5">
          <Textarea
            value={step.text}
            rows={3}
            maxLength={1000}
            placeholder="Hola {primer_nombre}, gracias por escribir a {negocio}…"
            onChange={(e) => onChange({ ...step, text: e.target.value })}
          />
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-text-3">Insertar:</span>
            {VARIABLES.map((v) => (
              <button
                key={v.token}
                type="button"
                title={v.label}
                onClick={() => onChange({ ...step, text: `${step.text}${v.token}` })}
                className="rounded-full border px-2 py-0.5 text-text-2 hover:bg-secondary"
              >
                {v.token}
              </button>
            ))}
          </div>
        </div>
      );
    case "send_catalog":
      return (
        <div className="space-y-2">
          <Pick
            value={step.itemId}
            onChange={(itemId) => onChange({ ...step, itemId })}
            options={options.catalog}
            empty="Tu catálogo está vacío"
          />
          <Input
            value={step.note ?? ""}
            maxLength={500}
            placeholder="Mensaje que acompaña (opcional)"
            onChange={(e) => onChange({ ...step, note: e.target.value })}
          />
        </div>
      );
    case "send_location":
      return (
        <Pick
          value={step.locationId}
          onChange={(locationId) => onChange({ ...step, locationId })}
          options={options.locations}
          empty="No hay ubicaciones dadas de alta (Ajustes → Agenda)"
        />
      );
    case "send_profile":
      return (
        <Pick
          value={step.userId}
          onChange={(userId) => onChange({ ...step, userId })}
          options={options.profiles.map((p) => ({ id: p.userId, name: p.name }))}
          empty="Nadie tiene «Mostrar a clientes» activo en su perfil"
        />
      );
    case "add_tag":
    case "remove_tag":
      return (
        <Pick
          value={step.tagId}
          onChange={(tagId) => onChange({ ...step, tagId })}
          options={options.tags}
          empty="Aún no hay etiquetas (créalas en Comercial → Etiquetas)"
        />
      );
    case "move_stage":
      return (
        <Pick
          value={step.stageId}
          onChange={(stageId) => onChange({ ...step, stageId })}
          options={options.stages.map((s) => ({ id: s.id, name: s.kind === "lost" ? `${s.name} (perdido)` : s.name }))}
          empty="No hay etapas"
        />
      );
    case "assign":
      return (
        <Pick
          value={step.userId}
          onChange={(userId) => onChange({ ...step, userId })}
          options={options.members.map((m) => ({ id: m.userId, name: m.name }))}
          empty="No hay miembros"
          none="Dejar sin asignar"
        />
      );
    case "create_task":
      return (
        <div className="space-y-2">
          <Input
            value={step.title}
            maxLength={200}
            placeholder="Llamar a {nombre}"
            onChange={(e) => onChange({ ...step, title: e.target.value })}
          />
          <div className="grid gap-2 sm:grid-cols-3">
            <Select value={step.priority} onChange={(e) => onChange({ ...step, priority: e.target.value as typeof step.priority })}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  Prioridad {PRIORITY_LABEL[p].toLowerCase()}
                </option>
              ))}
            </Select>
            <Select
              value={step.dueInHours === undefined ? "" : String(step.dueInHours)}
              onChange={(e) =>
                onChange({ ...step, dueInHours: e.target.value === "" ? undefined : Number(e.target.value) })
              }
            >
              <option value="">Sin fecha límite</option>
              <option value="1">En 1 hora</option>
              <option value="4">En 4 horas</option>
              <option value="24">En 1 día</option>
              <option value="48">En 2 días</option>
              <option value="168">En 1 semana</option>
            </Select>
            <Select value={step.assignTo ?? ""} onChange={(e) => onChange({ ...step, assignTo: e.target.value })}>
              <option value="">Sin asignar</option>
              <option value="conversation">Quien tiene el chat</option>
              {options.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
      );
    case "set_ai":
      return (
        <Select value={step.enabled ? "on" : "off"} onChange={(e) => onChange({ ...step, enabled: e.target.value === "on" })}>
          <option value="off">Apagar la IA (atiende una persona)</option>
          <option value="on">Encender la IA</option>
        </Select>
      );
    case "notify_owner":
      return (
        <Input
          value={step.text}
          maxLength={500}
          placeholder="Un cliente ({nombre}) necesita atención"
          onChange={(e) => onChange({ ...step, text: e.target.value })}
        />
      );
    case "wait":
      return <WaitEditor minutes={step.minutes} onChange={(minutes) => onChange({ ...step, minutes })} />;
    case "only_if":
      return (
        <div className="space-y-2">
          <p className="text-xs text-text-3">Si no se cumple, el flujo termina aquí.</p>
          <ConditionsEditor
            conditions={step.conditions}
            onChange={(conditions) => onChange({ ...step, conditions })}
            options={options}
          />
        </div>
      );
  }
}
