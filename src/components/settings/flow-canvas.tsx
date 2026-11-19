"use client";

import { createContext, Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Bot,
  ChevronDown,
  Clock,
  Filter,
  GitBranch,
  ClipboardList,
  MapPin,
  MessageSquare,
  MoveRight,
  Package,
  Plus,
  Tag,
  Trash2,
  UserCheck,
  UserRound,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  ConditionsEditor,
  StepParams,
  defaultStep,
  type AutomationOptions,
} from "@/components/settings/automation-editors";
import { describeConditions, describeStep, type Names } from "@/lib/automation-describe";
import {
  CATEGORY_LABEL,
  MAX_DEPTH,
  STEP_INFO,
  STEP_LABEL,
  flowIssues,
  type ActionStep,
  type BranchStep,
  type FlowCondition,
  type FlowStep,
  type FlowStepType,
  type StepCategory,
} from "@/lib/automation-flows";

/**
 * Editor VISUAL de macros y flujos, al estilo de n8n pero en una sola columna: el disparador arriba, cada paso es una
 * tarjeta con su icono y lo que hace en palabras, unidas por una línea con un «+» para insertar otro paso justo ahí.
 * Las ramas («Si… / Si no…») se abren en dos columnas, «Sí» y «No».
 */

const ICON: Record<FlowStepType, LucideIcon> = {
  send_text: MessageSquare,
  send_catalog: Package,
  send_location: MapPin,
  send_profile: UserRound,
  add_tag: Tag,
  remove_tag: Tag,
  move_stage: MoveRight,
  assign: UserCheck,
  create_task: ClipboardList,
  set_ai: Bot,
  notify_owner: Bell,
  wait: Clock,
  only_if: Filter,
  branch: GitBranch,
};

const TONE: Record<StepCategory, string> = {
  mensaje: "bg-brand-soft text-brand",
  crm: "bg-success-tint text-success-text",
  aviso: "bg-danger-tint text-danger-text",
  tiempo: "bg-secondary text-text-2",
  logica: "bg-warning-tint text-warning-text",
};

const CATEGORY_ORDER: StepCategory[] = ["mensaje", "crm", "aviso", "tiempo", "logica"];

const FreshContext = createContext<{ fresh: string | null; setFresh: (id: string | null) => void }>({
  fresh: null,
  setFresh: () => {},
});

export function namesFrom(o: AutomationOptions): Names {
  const map = <T,>(list: T[], id: (t: T) => string, name: (t: T) => string) =>
    Object.fromEntries(list.map((t) => [id(t), name(t)]));
  return {
    tags: map(o.tags, (t) => t.id, (t) => t.name),
    stages: map(o.stages, (t) => t.id, (t) => t.name),
    catalog: map(o.catalog, (t) => t.id, (t) => t.name),
    locations: map(o.locations, (t) => t.id, (t) => t.name),
    profiles: map(o.profiles, (t) => t.userId, (t) => t.name),
    members: map(o.members, (t) => t.userId, (t) => t.name),
  };
}

/* ------------------------------ piezas sueltas ----------------------------- */

/** Un nodo «fijo» del flujo (el inicio): tarjeta destacada con su contenido editable dentro. */
export function StartNode({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border-2 border-brand bg-card shadow-sm">
      <div className="flex items-center gap-3 p-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg">
          <Zap className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          {subtitle && <p className="text-xs text-text-3">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="space-y-2 border-t p-3">{children}</div>}
    </div>
  );
}

function Line() {
  return <div className="mx-auto h-4 w-px bg-border-strong" aria-hidden />;
}

function EndNode({ label, withLine }: { label: string; withLine: boolean }) {
  return (
    <>
      {withLine && <Line />}
      <div className="mx-auto w-fit rounded-full border bg-secondary px-3 py-1 text-xs font-semibold text-text-2">{label}</div>
    </>
  );
}

/** Qué pasos ofrece el menú «+»: una macro no espera y las ramas se anidan hasta `MAX_DEPTH`. */
export function paletteTypes(allowWait: boolean, depth: number): FlowStepType[] {
  return (Object.keys(STEP_INFO) as FlowStepType[]).filter(
    (t) => (allowWait || t !== "wait") && !(t === "branch" && depth >= MAX_DEPTH)
  );
}

/** La línea con su «+»: abre el menú de pasos agrupado por lo que hacen, cada uno con su explicación. */
function Connector({
  onAdd,
  allowWait,
  depth,
  empty = false,
}: {
  onAdd: (t: FlowStepType) => void;
  allowWait: boolean;
  depth: number;
  empty?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const types = paletteTypes(allowWait, depth);
  return (
    <div className="flex flex-col items-stretch">
      <Line />
      {empty ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-sm font-medium text-brand hover:bg-brand-soft"
        >
          <Plus className="h-4 w-4" /> Agrega el primer paso
        </button>
      ) : (
        <button
          type="button"
          aria-label="Agregar un paso aquí"
          title="Agregar un paso aquí"
          onClick={() => setOpen((v) => !v)}
          className="mx-auto flex h-6 w-6 items-center justify-center rounded-full border bg-card text-brand hover:bg-brand hover:text-brand-fg"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
      {open && (
        <div className="mt-2 space-y-3 rounded-lg border bg-card p-3 shadow-md">
          {CATEGORY_ORDER.map((cat) => {
            const inCat = types.filter((t) => STEP_INFO[t].category === cat);
            if (inCat.length === 0) return null;
            return (
              <div key={cat} className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-text-3">{CATEGORY_LABEL[cat]}</p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {inCat.map((t) => {
                    const Icon = ICON[t];
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onAdd(t);
                        }}
                        className="flex items-start gap-2 rounded-md border p-2 text-left hover:border-foreground"
                      >
                        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${TONE[cat]}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">{STEP_LABEL[t]}</span>
                          <span className="block text-xs text-text-3">{STEP_INFO[t].description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <button type="button" onClick={() => setOpen(false)} className="text-xs text-text-3 hover:text-foreground">
            Cancelar
          </button>
        </div>
      )}
      {!empty && <Line />}
    </div>
  );
}

function NodeHeader({
  step,
  summary,
  open,
  onToggle,
  incomplete,
  index,
  count,
  onMove,
  onRemove,
}: {
  step: FlowStep;
  summary: string;
  open: boolean;
  onToggle: () => void;
  incomplete: boolean;
  index: number;
  count: number;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const Icon = ICON[step.type];
  const tone = TONE[STEP_INFO[step.type].category];
  return (
    <div className="flex items-center gap-2 p-2.5">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${tone}`}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{STEP_LABEL[step.type]}</span>
            {incomplete && (
              <span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-text">
                Falta completar
              </span>
            )}
          </span>
          <span className="block truncate text-xs text-text-3">{summary}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-text-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          aria-label="Subir"
          disabled={index === 0}
          onClick={() => onMove(-1)}
          className="rounded p-1.5 text-text-3 hover:bg-secondary hover:text-foreground disabled:opacity-30"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Bajar"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
          className="rounded p-1.5 text-text-3 hover:bg-secondary hover:text-foreground disabled:opacity-30"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Quitar paso"
          onClick={onRemove}
          className="rounded p-1.5 text-text-3 hover:bg-secondary hover:text-foreground"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

type ListProps = {
  options: AutomationOptions;
  names: Names;
  allowWait: boolean;
  depth: number;
};

function ActionNode({
  step,
  onChange,
  index,
  count,
  onMove,
  onRemove,
  options,
  names,
}: {
  step: ActionStep;
  onChange: (s: FlowStep) => void;
  index: number;
  count: number;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  options: AutomationOptions;
  names: Names;
}) {
  const { fresh } = useContext(FreshContext);
  const [open, setOpen] = useState(step.id !== undefined && step.id === fresh);
  const incomplete = flowIssues({ conditions: [], steps: [step] }).length > 0;
  return (
    <div className="rounded-lg border bg-card shadow-sm">
      <NodeHeader
        step={step}
        summary={describeStep(step, names)}
        open={open}
        onToggle={() => setOpen((v) => !v)}
        incomplete={incomplete}
        index={index}
        count={count}
        onMove={onMove}
        onRemove={onRemove}
      />
      {open && (
        <div className="border-t p-3">
          <StepParams step={step} onChange={onChange} options={options} />
        </div>
      )}
    </div>
  );
}

function BranchNode({
  step,
  onChange,
  index,
  count,
  onMove,
  onRemove,
  props,
}: {
  step: BranchStep;
  onChange: (s: FlowStep) => void;
  index: number;
  count: number;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  props: ListProps;
}) {
  const { fresh } = useContext(FreshContext);
  const [open, setOpen] = useState(step.id !== undefined && step.id === fresh);
  const incomplete = step.conditions.length === 0;
  const next = { ...props, depth: props.depth + 1 };
  return (
    <div className="rounded-lg border bg-card shadow-sm">
      <NodeHeader
        step={step}
        summary={describeStep(step, props.names)}
        open={open}
        onToggle={() => setOpen((v) => !v)}
        incomplete={incomplete}
        index={index}
        count={count}
        onMove={onMove}
        onRemove={onRemove}
      />
      {open && (
        <div className="space-y-2 border-t p-3">
          <p className="text-xs text-text-3">Si se cumplen todas estas condiciones, sigue por «Sí»; si no, por «No».</p>
          <ConditionsEditor
            conditions={step.conditions}
            onChange={(conditions) => onChange({ ...step, conditions })}
            options={props.options}
          />
        </div>
      )}
      <div className="grid gap-3 border-t p-3 md:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-success-soft bg-success-tint/40 p-2.5">
          <p className="text-xs font-semibold text-success-text uppercase">Sí se cumple</p>
          <StepList steps={step.then} onChange={(then) => onChange({ ...step, then })} {...next} />
        </div>
        <div className="min-w-0 rounded-lg border border-danger-soft bg-danger-tint/40 p-2.5">
          <p className="text-xs font-semibold text-danger-text uppercase">No se cumple</p>
          <StepList steps={step.else} onChange={(els) => onChange({ ...step, else: els })} {...next} />
        </div>
      </div>
    </div>
  );
}

function StepList({ steps, onChange, ...props }: { steps: FlowStep[]; onChange: (s: FlowStep[]) => void } & ListProps) {
  const { setFresh } = useContext(FreshContext);
  const insertAt = (i: number, type: FlowStepType) => {
    const s = defaultStep(type);
    setFresh(s.id ?? null);
    onChange([...steps.slice(0, i), s, ...steps.slice(i)]);
  };
  const update = (i: number, s: FlowStep) => onChange(steps.map((x, k) => (k === i ? s : x)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= steps.length) return;
    const next = steps.slice();
    [next[i], next[j]] = [next[j] as FlowStep, next[i] as FlowStep];
    onChange(next);
  };

  if (steps.length === 0) {
    return <Connector onAdd={(t) => insertAt(0, t)} allowWait={props.allowWait} depth={props.depth} empty />;
  }
  return (
    <div className="flex flex-col">
      {steps.map((s, i) => (
        <Fragment key={s.id ?? i}>
          <Connector onAdd={(t) => insertAt(i, t)} allowWait={props.allowWait} depth={props.depth} />
          {s.type === "branch" ? (
            <BranchNode
              step={s}
              onChange={(n) => update(i, n)}
              index={i}
              count={steps.length}
              onMove={(d) => move(i, d)}
              onRemove={() => onChange(steps.filter((_, k) => k !== i))}
              props={props}
            />
          ) : (
            <ActionNode
              step={s}
              onChange={(n) => update(i, n)}
              index={i}
              count={steps.length}
              onMove={(d) => move(i, d)}
              onRemove={() => onChange(steps.filter((_, k) => k !== i))}
              options={props.options}
              names={props.names}
            />
          )}
        </Fragment>
      ))}
      <Connector onAdd={(t) => insertAt(steps.length, t)} allowWait={props.allowWait} depth={props.depth} />
    </div>
  );
}

/** «Solo continúa si…»: el filtro de todo el flujo, entre el inicio y los pasos. */
function FilterNode({
  conditions,
  onChange,
  options,
  names,
}: {
  conditions: FlowCondition[];
  onChange: (c: FlowCondition[]) => void;
  options: AutomationOptions;
  names: Names;
}) {
  const [open, setOpen] = useState(false);
  const summary = conditions.length ? `Solo si ${describeConditions(conditions, names)}` : "Sin filtro: sigue siempre";
  return (
    <div className="rounded-lg border bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-2.5 text-left"
      >
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${TONE.logica}`}>
          <Filter className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold uppercase">Filtro (opcional)</span>
          <span className="block truncate text-xs text-text-3">{summary}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-text-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-2 border-t p-3">
          <p className="text-xs text-text-3">
            Si no se cumplen todas, el flujo no arranca. Déjalo vacío para que corra siempre que pase el evento.
          </p>
          <ConditionsEditor conditions={conditions} onChange={onChange} options={options} />
        </div>
      )}
    </div>
  );
}

/**
 * El lienzo completo. `start` es el nodo de inicio (en un flujo, el disparador; en una macro, «la lanzas tú»);
 * `filter` solo existe en los flujos.
 */
export function FlowCanvas({
  start,
  filter,
  steps,
  onChange,
  options,
  allowWait,
  endLabel,
}: {
  start: ReactNode;
  filter?: { conditions: FlowCondition[]; onChange: (c: FlowCondition[]) => void };
  steps: FlowStep[];
  onChange: (s: FlowStep[]) => void;
  options: AutomationOptions;
  allowWait: boolean;
  endLabel: string;
}) {
  const names = useMemo(() => namesFrom(options), [options]);
  const [fresh, setFresh] = useState<string | null>(null);
  const ctx = useMemo(() => ({ fresh, setFresh }), [fresh]);
  return (
    <FreshContext.Provider value={ctx}>
      <div className="mx-auto w-full max-w-3xl rounded-xl bg-secondary/40 p-3 sm:p-4">
        {start}
        {filter && (
          <>
            <Line />
            <FilterNode conditions={filter.conditions} onChange={filter.onChange} options={options} names={names} />
          </>
        )}
        <StepList steps={steps} onChange={onChange} options={options} names={names} allowWait={allowWait} depth={1} />
        <EndNode label={endLabel} withLine={steps.length === 0} />
      </div>
    </FreshContext.Provider>
  );
}
