"use client";
import { OperatorText } from "@/components/operator-provider";

import { FixedMessagesCard } from "@/components/agent/fixed-messages-card";
import { cachedGet } from "@/lib/client-cache";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, FileText, Link2, Pencil, Plus, RotateCcw, Send, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";
import { BundleTab } from "@/components/agent/bundle-tab";
import { KB_TEMPLATES, cleanTemplateAnswer, hasPlaceholder, templateAnswer, type KbTemplate } from "@/lib/kb-templates";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { MediaBlock } from "@/components/inbox/message-thread";
import type { MessageMediaDto } from "@/lib/types";
import { StaffTab } from "@/components/agent/staff-tab";
import { ClientModeTab } from "@/components/agent/client-mode-tab";
import {
  EMPTY_SECTIONS,
  behaviorPatch,
  composePromptSections,
  parsePromptSections,
  visibleSections,
  type SectionId,
  type Sections,
} from "@/lib/prompt-sections";
import { AttachmentsEditor } from "@/components/agent/attachments-editor";
import { AutomationTab } from "@/components/agent/automation-tab";
import { AgentModeCard, type AgentMode } from "@/components/agent/agent-mode-card";
import { parseAttachments, type Attachment } from "@/lib/message-attachments";
import { CHANNEL_ORDER, type Channel } from "@/lib/channels";
import { AiChannelsCard } from "@/components/agent/ai-channels-card";

type ResponseLength = "breve" | "normal" | "detallado";
type PromptMode = "structured" | "raw";

type Profile = {
  enabled: boolean;
  name: string;
  tone: string | null;
  instructions: string | null;
  escalationRules: string | null;
  greeting: string | null;
  persona: string | null;
  objective: string | null;
  keyInfo: string | null;
  doNot: string | null;
  promptMode: PromptMode;
  rawPrompt: string | null;
  responseLength: ResponseLength;
  useEmojis: boolean;
  retargetingEnabled: boolean;
  retargetingDelayHours: number;
  retargetingMessage: string | null;
  retargetingSkipHandoff: boolean;
  retargetingStageIds: string[] | null;
  inactivityEnabled: boolean;
  inactivityDelayMinutes: number;
  inactivityMessage: string | null;
  inactivityMaxReminders: number;
  inactivitySkipHandoff: boolean;
  inactivityStageIds: string[] | null;
  retargetingAi: boolean;
  inactivityAi: boolean;
  avoidRepeats: boolean;
  neverSilent: boolean;
  /** Canales donde la IA NO responde. */
  aiDisabledChannels: string[];
  /** "legacy" = atajos de código como siempre; "agent" = el modelo decide agenda, información y cortesías. */
  agentMode: AgentMode;
};

type KbEntry = {
  id: string;
  kind: "qa" | "block" | "pdf" | "url" | "nocodb" | "csv";
  question: string | null;
  answer: string | null;
  content: string | null;
  mediaMime: string | null;
  linkUrl: string | null;
  docName: string | null;
  /** Adjuntos extra: producto, perfil, lugar, enlace o archivo (ver `lib/message-attachments.ts`). */
  attachments?: unknown[] | null;
  fileName: string | null;
  sourceUrl: string | null;
  syncStatus: "ok" | "error" | null;
  syncError: string | null;
  lastSyncedAt: string | null;
  updatedAt: string;
};

const KB_MEDIA_ACCEPT = "image/png,image/jpeg,image/webp,video/*";

/** Fuentes por documento (PDF, página web, NocoDB): viven en su propia pestaña. */
const isDocKind = (kind: KbEntry["kind"]) => kind === "pdf" || kind === "url" || kind === "nocodb" || kind === "csv";

const KB_SOURCE_LABEL: Record<KbEntry["kind"], string> = {
  qa: "Pregunta / respuesta",
  block: "Texto libre",
  pdf: "PDF",
  url: "Página web",
  nocodb: "NocoDB",
  csv: "CSV",
};

type Tab = "comportamiento" | "canales" | "automatizacion" | "etapas" | "conocimiento" | "documentos" | "staff" | "clientes" | "respaldo" | "probar";

const TABS: { id: Tab; label: string }[] = [
  { id: "comportamiento", label: "Comportamiento" },
  { id: "canales", label: "Canales" },
  { id: "automatizacion", label: "Seguimiento" },
  { id: "etapas", label: "Etapas" },
  { id: "conocimiento", label: "Conocimiento" },
  { id: "documentos", label: "Fuentes" },
  { id: "staff", label: "Modo staff" },
  { id: "clientes", label: "Modo clientes" },
  { id: "respaldo", label: "Importar / exportar" },
  { id: "probar", label: "Probar agente" },
];

type StageBehavior = {
  id: string;
  name: string;
  kind: "open" | "won" | "lost";
  agentInstructions: string | null;
  retargetingMessage: string | null;
  inactivityMessage: string | null;
};

/** Campos de texto de StageBehavior que se editan y guardan con el mismo patrón (blur = guardar). */
type StageTextField = "agentInstructions" | "retargetingMessage" | "inactivityMessage";

export function AgentClient() {
  const [tab, setTab] = useState<Tab>("comportamiento");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [aiConfigured, setAiConfigured] = useState(true);
  /** Quién paga la IA según el negocio (`null` = de siempre). */
  const [availableChannels, setAvailableChannels] = useState<readonly Channel[]>(CHANNEL_ORDER);
  const [entries, setEntries] = useState<KbEntry[]>([]);
  const [kbSize, setKbSize] = useState<{ chars: number; warnAt: number; warning: boolean } | null>(null);
  const [saved, setSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [nocodbEnabled, setNocodbEnabled] = useState(false);

  useEffect(() => {
    fetch("/api/kb/nocodb/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setNocodbEnabled(Boolean(data?.enabled)))
      .catch(() => null);
  }, []);

  const refetch = useCallback(async () => {
    const [p, kb, size] = await Promise.all([
      fetch("/api/agent/profile").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/kb").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/kb/size").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null, null]);
    if (p) {
      setProfile(p.profile);
      setAiConfigured(p.aiConfigured);
      if (Array.isArray(p.availableChannels)) setAvailableChannels(p.availableChannels);
    }
    if (kb) setEntries(kb.entries);
    if (size) setKbSize(size);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  if (!profile) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Cargando…
      </div>
    );
  }

  async function saveProfile(patch: Partial<Profile>) {
    const res = await fetch("/api/agent/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    // «Guardado ✓» solo si de verdad se guardó; si falló, se dice y se recarga lo que sí quedó.
    if (res?.ok) {
      setSaveFailed(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } else {
      setSaved(false);
      setSaveFailed(true);
    }
    void refetch();
  }

  return (
    <div className="mx-auto flex h-full w-full flex-col">
      <div className="flex items-center justify-between gap-1 overflow-x-auto border-b px-4 sm:px-6" role="tablist" aria-label="Secciones del agente">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold uppercase transition-colors",
              tab === t.id
                ? "border-brand text-brand-text"
                : "border-transparent text-text-2 hover:text-foreground"
            )}
          >
            {t.label}
            {t.id === "conocimiento" && entries.filter((e) => !isDocKind(e.kind)).length > 0 && (
              <span className="ml-1.5 text-text-3">({entries.filter((e) => !isDocKind(e.kind)).length})</span>
            )}
          </button>
        ))}
        <div className="ml-auto flex shrink-0 items-center gap-3 py-1.5">
          {saved && <span className="text-xs text-primary">Guardado ✓</span>}
          {saveFailed && !saved && <span role="alert" className="text-xs text-destructive">No se pudo guardar. Intenta de nuevo.</span>}
          <span className="text-sm text-muted-foreground">
            {profile.enabled ? "Encendido" : "Apagado"}
          </span>
          <button
            role="switch"
            aria-checked={profile.enabled}
            aria-label="Agente encendido"
            disabled={!aiConfigured}
            onClick={() => void saveProfile({ enabled: !profile.enabled })}
            className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-40 ${
              profile.enabled ? "bg-brand" : "bg-border-strong"
            }`}
          >
            {/*
              `shadow-sm` no es adorno: el pomo es blanco (`--knob`) y sobre el
              fondo encendido se perdía, así que el interruptor parecía una
              pastilla sólida sin control (#53). El de la bandeja ya la
              llevaba; este era el único del producto sin ella. Mismos tokens
              que allí, para que no vuelvan a divergir.
            */}
            <span
              className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-knob shadow-sm transition-transform ${
                profile.enabled ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!aiConfigured && (
          <div className="mx-4 mt-4 rounded-lg border border-brand-soft bg-brand-tint p-5 text-center sm:mx-6 sm:mt-6 sm:p-6">
            <Sparkles className="mx-auto mb-2 h-8 w-8 text-primary" />
            <p className="font-medium">Tu agente de IA aún no está activado</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              <OperatorText text="{operador} lo activa por ti; no necesitas conectar nada. Mientras tanto puedes dejar listo el comportamiento y el conocimiento aquí abajo." />
            </p>
          </div>
        )}

        <div className={tab === "probar" ? "h-full p-4 sm:p-6" : "p-4 sm:px-6 sm:py-4"}>
          {tab === "comportamiento" ? (
            <>
              <AgentModeCard
                value={profile.agentMode ?? "legacy"}
                onChange={(agentMode) => saveProfile({ agentMode })}
              />
              <BehaviorTab
                profile={profile}
                onAutosaved={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
              />
            </>
          ) : tab === "respaldo" ? (
            <BundleTab onApplied={() => void refetch()} />
          ) : tab === "canales" ? (
            <AiChannelsCard
              channels={availableChannels}
              disabled={profile.aiDisabledChannels ?? []}
              onChange={(next) => void saveProfile({ aiDisabledChannels: next })}
            />
          ) : tab === "automatizacion" ? (
            <AutomationTab profile={profile} onSave={saveProfile} />
          ) : tab === "etapas" ? (
            <StagesTab />
          ) : tab === "conocimiento" ? (
            <KbSection
              mode="conocimiento"
              entries={entries}
              kbSize={kbSize}
              nocodbEnabled={nocodbEnabled}
              onChanged={() => void refetch()}
            />
          ) : tab === "documentos" ? (
            <KbSection
              mode="documentos"
              entries={entries}
              kbSize={kbSize}
              nocodbEnabled={nocodbEnabled}
              onChanged={() => void refetch()}
            />
          ) : tab === "staff" ? (
            <StaffTab />
          ) : tab === "clientes" ? (
            <ClientModeTab />
          ) : (
            <TestAgentTab agentName={profile.name} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Textarea que crece con su contenido: el texto largo se lee completo, sin scroll interno. */
function AutoTextarea({
  value,
  onChange,
  minRows = 3,
  ...props
}: {
  value: string;
  onChange: (v: string) => void;
  minRows?: number;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "rows">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + 2 + "px";
  }, [value]);
  return (
    <Textarea
      ref={ref}
      rows={minRows}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="resize-y overflow-hidden leading-relaxed"
      {...props}
    />
  );
}

/** Tarjeta colapsable del apartado de identidad. */
function FieldCard({
  title,
  tone,
  className,
  defaultOpen = true,
  children,
}: {
  title: string;
  description: string;
  tone?: "danger";
  className?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card className={cn(tone === "danger" && "border-destructive/40", className)}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-6 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className={cn("block font-semibold uppercase", tone === "danger" && "text-destructive")}>
            {title}
          </span>
        </span>
        <ChevronDown
          className={cn("mt-1 h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")}
        />
      </button>
      {open && <CardContent className="space-y-4">{children}</CardContent>}
    </Card>
  );
}

/** Card cuyo contenido se colapsa/expande haciendo clic en el encabezado, cerrada por default. */
function CollapsibleCard({
  title,
  children,
}: {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-6 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold uppercase leading-snug tracking-tight">{title}</span>
        </span>
        <ChevronDown
          className={cn("mt-1 h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")}
        />
      </button>
      {open && <CardContent className="space-y-3">{children}</CardContent>}
    </Card>
  );
}

/**
 * Al pasar a modo "Prompt libre" por primera vez, el textarea no puede salir
 * vacío: el negocio ya tenía persona/objetivo/keyInfo/doNot/escalationRules
 * configurados campo por campo, y verlos "desaparecer" de la vista (aunque
 * sigan guardados) se lee como que se perdió el trabajo. Se arma un texto
 * equivalente con lo que ya había, en el mismo orden que usa el prompt final
 * (`buildAgentSystemPrompt`), para que el negocio lo vea, lo ajuste y lo
 * guarde con continuidad en vez de partir de cero.
 */
function sectionsFromStructured(p: Profile): Sections {
  const LENGTH_LINE: Record<ResponseLength, string> = {
    breve: "Estilo de respuesta: MUY breve — una o dos frases cortas, directo al punto.",
    normal: "Estilo de respuesta: conversacional, del largo natural de un chat de WhatsApp.",
    detallado: "Estilo de respuesta: detallado — explica bien, puedes usar varias frases u ordenar en pasos cuando ayude.",
  };
  const any = [p.persona, p.objective, p.keyInfo, p.instructions, p.doNot, p.escalationRules, p.tone, p.greeting].some(
    (x) => x?.trim()
  );
  if (!any) return { ...EMPTY_SECTIONS };
  return {
    ...EMPTY_SECTIONS,
    persona: p.persona ?? "",
    objetivo: p.objective ?? "",
    estilo: [
      p.tone ? `Tono: ${p.tone}` : "",
      LENGTH_LINE[p.responseLength],
      p.useEmojis ? "Puedes usar emojis ocasionales si encajan con el tono — sin abusar." : "No uses emojis.",
    ]
      .filter(Boolean)
      .join("\n"),
    extra: [p.keyInfo ? `Información clave (tenla siempre presente al responder):\n${p.keyInfo}` : "", p.instructions ?? ""]
      .filter(Boolean)
      .join("\n\n"),
    nohacer: p.doNot ?? "",
    escalado: p.escalationRules ?? "",
    saludo: p.greeting ?? "",
  };
}

function BehaviorTab({
  profile,
  onAutosaved,
}: {
  profile: Profile;
  /** Para que el perfil del padre quede al día sin releerlo (releerlo pisaría lo que se sigue escribiendo). */
  onAutosaved: (patch: Partial<Profile>) => void;
}) {
  // El prompt se edita por SECCIONES (una tarjeta por tema); por debajo sigue siendo un solo texto con formato fijo.
  const [sections, setSections] = useState<Sections>(() =>
    profile.rawPrompt?.trim() ? parsePromptSections(profile.rawPrompt) : sectionsFromStructured(profile)
  );
  const [form, setForm] = useState(() => ({
    ...profile,
    promptMode: "raw" as const,
    rawPrompt: composePromptSections(sections),
  }));
  // Un guardado propio (autoguardado) actualiza `profile` en el padre: esa vuelta NO debe pisar el formulario, que
  // puede traer texto más nuevo que lo recién guardado.
  const skipSync = useRef(false);
  useEffect(() => {
    if (skipSync.current) {
      skipSync.current = false;
      return;
    }
    setForm((prev) => ({
      ...profile,
      promptMode: "raw",
      // No pisa lo que el negocio esté editando si el perfil se refresca por
      // otra causa (ej. el switch de Encendido) mientras este textarea sigue
      // siendo la fuente real de verdad para el prompt.
      rawPrompt: profile.rawPrompt?.trim() ? profile.rawPrompt : prev.rawPrompt ?? "",
    }));
    // Si el prompt cambió por fuera de estas tarjetas, se vuelven a leer; si es lo mismo que ya muestran, no se tocan
    // (así no se pierde un salto de línea que se esté escribiendo).
    if (profile.rawPrompt?.trim()) {
      setSections((prev) => (profile.rawPrompt === composePromptSections(prev) ? prev : parsePromptSections(profile.rawPrompt)));
    }
  }, [profile]);

  // Autoguardado del comportamiento. Con el prompt por encima del límite no se guarda (queda el último válido).
  // Solo se manda LO QUE ESTA PANTALLA EDITA (el prompt): mandar el perfil entero pisaba con la copia vieja lo que otras
  // tarjetas guardaron después (mensajes fijos, automatización…).
  const tooLong = (form.rawPrompt ?? "").length > RAW_PROMPT_MAX_LENGTH;
  const patch = useMemo(() => behaviorPatch({ rawPrompt: form.rawPrompt }), [form.rawPrompt]);
  const lastValid = useRef(patch);
  if (!tooLong) lastValid.current = patch;
  const { status, retry } = useAutosave({
    value: lastValid.current,
    ready: true,
    delay: 1500,
    save: async (v) => {
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(v),
      }).catch(() => null);
      if (!res?.ok) return false;
      skipSync.current = true;
      onAutosaved(v);
      return true;
    },
  });

  function editSection(id: SectionId, value: string) {
    const next = { ...sections, [id]: value };
    setSections(next);
    setForm((f) => ({ ...f, promptMode: "raw", rawPrompt: composePromptSections(next) }));
  }

  return (
    <div className="space-y-5">
      {status !== "idle" && (
        <div className="flex justify-end">
          <SaveIndicator status={status} onRetry={retry} />
        </div>
      )}

      <div className="space-y-4">
        {visibleSections(sections).map((def) => {
          const preview = sections[def.id].trim().replace(/\s+/g, " ").slice(0, 160);
          return (
            // Contraída por defecto (como Conocimiento): título, para qué sirve y el inicio de lo que dice.
            <CollapsibleCard
              key={def.id}
              title={def.title}
              description={
                <>
                  {def.hint}
                  <span className="mt-1 block truncate text-xs text-text-3">{preview || "Vacía"}</span>
                </>
              }
            >
              <AutoTextarea
                id={`prompt-${def.id}`}
                minRows={def.id === "persona" || def.id === "objetivo" ? 3 : 4}
                placeholder={def.placeholder}
                value={sections[def.id]}
                onChange={(v) => editSection(def.id, v)}
              />
            </CollapsibleCard>
          );
        })}
        <p
          className={cn(
            "text-xs tabular-nums",
            (form.rawPrompt ?? "").length > RAW_PROMPT_MAX_LENGTH ? "text-destructive" : "text-text-3"
          )}
        >
          {(form.rawPrompt ?? "").length.toLocaleString("es-MX")} / {RAW_PROMPT_MAX_LENGTH.toLocaleString("es-MX")} caracteres
          {(form.rawPrompt ?? "").length > RAW_PROMPT_MAX_LENGTH && " — recorta el texto para poder guardar"}
        </p>
      </div>

      <FixedMessagesCard />
    </div>
  );
}

/**
 * Comportamiento adicional por etapa del pipeline: cada etapa puede sumarle
 * al comportamiento base instrucciones que SOLO aplican mientras el lead
 * está ahí. Vive en Agente (no en Pipeline → Gestionar etapas) porque es
 * configuración del agente, no de la estructura del embudo.
 */
function StagesTab() {
  const [stages, setStages] = useState<StageBehavior[] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  // `stages[i][field]` se actualiza en cada tecleo (onChange, más abajo) para
  // que el textarea sea controlado, así que NO sirve como "último valor
  // guardado" contra el que comparar en el blur — para cuando el blur
  // dispara, ya quedó igual al valor que se está a punto de guardar y el
  // guardado se saltaba siempre. Este ref sí guarda el último valor
  // confirmado por el servidor, por eso el guardado nunca llegaba a la
  // pestaña Etapas. Una entrada por campo (`${stageId}:${field}`), porque
  // cada etapa ahora tiene tres textareas independientes.
  const savedValues = useRef<Record<string, string>>({});

  const refetch = useCallback(async () => {
    const res = await cachedGet("/api/pipeline/stages").catch(() => null);
    if (res?.ok) {
      const data = await res.json();
      const sorted = [...data.stages].sort(
        (a: { position: number }, b: { position: number }) => a.position - b.position
      );
      for (const s of sorted) {
        savedValues.current[`${s.id}:agentInstructions`] = s.agentInstructions ?? "";
        savedValues.current[`${s.id}:retargetingMessage`] = s.retargetingMessage ?? "";
        savedValues.current[`${s.id}:inactivityMessage`] = s.inactivityMessage ?? "";
      }
      setStages(sorted);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function save(stage: StageBehavior, field: StageTextField, value: string) {
    const trimmed = value.trim();
    const key = `${stage.id}:${field}`;
    if (trimmed === (savedValues.current[key] ?? "")) return;
    const res = await fetch(`/api/pipeline/stages/${stage.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ [field]: trimmed || null }),
    }).catch(() => null);
    if (!res?.ok) return;
    savedValues.current[key] = trimmed;
    setSaved(key);
    setTimeout(() => setSaved((s) => (s === key ? null : s)), 2000);
  }

  function setField(stageId: string, field: StageTextField, value: string) {
    setStages((prev) =>
      prev ? prev.map((p) => (p.id === stageId ? { ...p, [field]: value } : p)) : prev
    );
  }

  if (!stages) {
    return <p className="text-sm text-muted-foreground">Cargando…</p>;
  }

  return (
    <div className="w-full space-y-4">
      {stages.map((s) => {
        const savedKey = `${s.id}:agentInstructions`;
        const kindLabel = s.kind === "won" ? "Ganado" : s.kind === "lost" ? "Perdido" : null;
        const state = (s.agentInstructions ?? "").trim() ? "Con instrucciones" : "Sin instrucciones";
        return (
          <CollapsibleSection key={s.id} title={s.name} summary={kindLabel ? `${kindLabel} · ${state}` : state}>
            <AutoTextarea
              minRows={3}
              placeholder={`Instrucciones del agente solo para "${s.name}" (opcional)…`}
              value={s.agentInstructions ?? ""}
              onChange={(v) => setField(s.id, "agentInstructions", v)}
              onBlur={(e) => void save(s, "agentInstructions", e.target.value)}
            />
            {saved === savedKey && <span className="text-xs text-primary">Guardado ✓</span>}
          </CollapsibleSection>
        );
      })}
      {stages.length === 0 && <p className="py-2 text-center text-xs text-muted-foreground">Sin etapas todavía.</p>}
    </div>
  );
}

/** Avatar del agente: el logo del negocio (Marca); sin logo, la inicial del agente. */
function AgentAvatar({ name }: { name: string }) {
  const [failed, setFailed] = useState(false);
  if (!failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- logo propio servido por la app
      <img
        src="/api/branding/logo"
        alt=""
        aria-hidden
        onError={() => setFailed(true)}
        className="h-7 w-7 shrink-0 rounded-full bg-card object-contain"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-brand-fg"
    >
      {(name.trim()[0] ?? "A").toUpperCase()}
    </span>
  );
}

function TestAgentTab({ agentName }: { agentName: string }) {
  const [messages, setMessages] = useState<
    { id: string; direction: "in" | "out"; text: string | null; media?: MessageMediaDto | null }[]
  >([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"agent" | "staff" | "client">("agent");
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [staffId, setStaffId] = useState("");
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [clientId, setClientId] = useState("");
  /** Cuál de los 10 clientes simulados escribe: cada uno tiene su chat, su ficha y sus citas de prueba. */
  const [slot, setSlot] = useState(1);
  const slotRef = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  const refetch = useCallback(async () => {
    const wanted = slotRef.current;
    const res = await fetch(`/api/agent/test?slot=${wanted}`).catch(() => null);
    if (res?.ok) {
      const data = await res.json();
      if (slotRef.current === wanted) setMessages(data.messages);
    }
  }, []);

  function changeSlot(next: number) {
    if (next === slotRef.current) return;
    slotRef.current = next;
    setSlot(next);
    setMessages([]);
    setError(null);
    setInput("");
    void refetch();
  }

  useEffect(() => {
    void refetch();
    fetch("/api/agent/staff")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = (d?.staff ?? []) as { id: string; name: string }[];
        setStaff(list.map((p) => ({ id: p.id, name: p.name })));
      })
      .catch(() => null);
    fetch("/api/agent/clients")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = (d?.clients ?? []) as { id: string; name: string }[];
        setClients(list.map((c) => ({ id: c.id, name: c.name })));
      })
      .catch(() => null);
  }, [refetch]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const activeStaff = mode === "staff" ? staffId : "";
  const staffName = staff.find((p) => p.id === staffId)?.name;
  const needsStaff = mode === "staff" && !staffId;
  const activeClient = mode === "client" ? clientId : "";
  const clientName = clients.find((c) => c.id === clientId)?.name;
  const needsClient = mode === "client" && !clientId;

  async function send() {
    const text = input.trim();
    if (!text || sending || needsStaff || needsClient) return;
    const sentSlot = slotRef.current;
    setSending(true);
    setError(null);
    setInput("");
    // Optimista: el mensaje del "cliente" aparece de inmediato.
    setMessages((prev) => [...prev, { id: `tmp-${Date.now()}`, direction: "in", text }]);
    const res = await fetch("/api/agent/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text,
        slot: sentSlot,
        ...(activeStaff ? { staffId: activeStaff } : {}),
        ...(activeClient ? { clientId: activeClient } : {}),
      }),
    }).catch(() => null);
    setSending(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      if (slotRef.current === sentSlot) {
        setError(body?.error?.message ?? "No se pudo enviar el mensaje de prueba");
        void refetch();
      }
      return;
    }
    const data = await res.json();
    if (slotRef.current === sentSlot) setMessages(data.messages);
  }

  async function reset() {
    setSending(true);
    const resetSlot = slotRef.current;
    await fetch(`/api/agent/test?slot=${resetSlot}`, { method: "DELETE" }).catch(() => null);
    setSending(false);
    if (slotRef.current !== resetSlot) return;
    setMessages([]);
    setError(null);
  }

  /** Cambiar de modo o de persona empieza una conversación nueva: el historial de uno confunde al otro. */
  function changeMode(next: "agent" | "staff" | "client") {
    if (next === mode) return;
    setMode(next);
    void reset();
  }
  function changeStaff(id: string) {
    setStaffId(id);
    void reset();
  }
  function changeClient(id: string) {
    setClientId(id);
    void reset();
  }

  return (
    <div className="grid w-full items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="space-y-2">
            <Label>Probar como</Label>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Modo de prueba">
              {(
                [
                  ["agent", "Agente"],
                  ["staff", "Staff"],
                  ["client", "Cliente"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mode === id}
                  onClick={() => changeMode(id)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-semibold transition-colors",
                    mode === id ? "bg-background text-foreground shadow-sm" : "text-text-2 hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {mode === "staff" && (
            <div className="space-y-1.5">
              <Label htmlFor="test-staff">Persona del equipo</Label>
              <select
                id="test-staff"
                value={staffId}
                onChange={(e) => changeStaff(e.target.value)}
                className="h-10 w-full rounded-md border border-border-strong bg-background px-3 text-sm"
              >
                <option value="">Elige a alguien…</option>
                {staff.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {staff.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Aún no hay cuentas en el equipo. Se agregan en Ajustes → Equipo.
                </p>
              )}
            </div>
          )}

          {mode === "client" && (
            <div className="space-y-1.5">
              <Label htmlFor="test-client">Cliente registrado</Label>
              <select
                id="test-client"
                value={clientId}
                onChange={(e) => changeClient(e.target.value)}
                className="h-10 w-full rounded-md border border-border-strong bg-background px-3 text-sm"
              >
                <option value="">Elige a un cliente…</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {clients.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Aún no hay clientes registrados. Se agregan en Modo clientes. Recuerda encender el modo y escribir el
                  prompt de soporte.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Solo funciona con el Modo clientes encendido y con prompt de soporte.
                </p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label>Cliente simulado</Label>
            <div className="grid grid-cols-5 gap-1" role="tablist" aria-label="Cliente simulado">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="tab"
                  aria-selected={slot === n}
                  aria-label={`Cliente ${n}`}
                  onClick={() => changeSlot(n)}
                  className={cn(
                    "rounded-md border px-2 py-1.5 text-sm font-semibold transition-colors",
                    slot === n
                      ? "border-brand bg-brand text-brand-fg"
                      : "border-border-strong bg-background text-text-2 hover:text-foreground"
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Cada número es una persona distinta con su propio chat, datos y citas de prueba. Úsalos para ver cómo
              agenda el agente con varios clientes a la vez.
            </p>
          </div>

          <Button variant="outline" size="sm" onClick={() => void reset()} disabled={sending}>
            <RotateCcw className="h-3.5 w-3.5" /> Reiniciar este chat
          </Button>
        </CardContent>
      </Card>

      <div className="flex min-w-0 flex-col rounded-2xl border bg-card shadow-sm">
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <AgentAvatar name={agentName} />
          <p className="text-sm font-semibold">
            {mode === "staff"
              ? `Modo staff${staffName ? ` · ${staffName}` : ""}`
              : mode === "client"
                ? `Modo clientes${clientName ? ` · ${clientName}` : ""}`
                : agentName || "Agente"}
            <span className="font-normal text-muted-foreground"> · Cliente {slot}</span>
          </p>
        </div>
        <div
          ref={scrollRef}
          className="flex h-[min(38rem,calc(100dvh-18rem))] min-h-[22rem] flex-col gap-2 overflow-y-auto p-4"
        >
          {messages.length === 0 && (
            <p className="m-auto max-w-[18rem] text-center text-xs text-muted-foreground">
              {needsStaff
                ? "Elige a una persona del equipo para empezar."
                : needsClient
                  ? "Elige a un cliente registrado para empezar."
                  : "Envía un mensaje para probar al agente."}
            </p>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={cn(
                "max-w-[80%] rounded-2xl px-3 py-2 text-sm",
                m.direction === "in"
                  ? "self-end bg-brand text-brand-fg"
                  : "self-start bg-muted text-foreground"
              )}
            >
              {m.media && (
                <div className={m.text || m.media.caption ? "mb-1.5" : undefined}>
                  <MediaBlock media={m.media} />
                </div>
              )}
              {m.media?.caption && m.media.kind !== "audio" && (
                <p className="whitespace-pre-wrap">{m.media.caption}</p>
              )}
              {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t p-2.5">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void send();
            }}
            placeholder={needsStaff ? "Elige a una persona primero…" : needsClient ? "Elige a un cliente primero…" : "Escribe un mensaje…"}
            className="h-10 rounded-full px-4"
            disabled={sending || needsStaff || needsClient}
          />
          <Button
            size="icon"
            className="h-10 w-10 shrink-0 rounded-full p-0"
            aria-label="Enviar mensaje"
            onClick={() => void send()}
            disabled={sending || !input.trim() || needsStaff || needsClient}
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
        {error && <p className="px-4 pb-3 text-sm text-destructive">{error}</p>}
      </div>
    </div>
  );
}

function KbSection({
  mode,
  entries: allEntries,
  kbSize,
  nocodbEnabled,
  onChanged,
}: {
  mode: "conocimiento" | "documentos";
  entries: KbEntry[];
  kbSize: { chars: number; warnAt: number; warning: boolean } | null;
  nocodbEnabled: boolean;
  onChanged: () => void;
}) {
  const entries = allEntries.filter((e) => (mode === "documentos") === isDocKind(e.kind));
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState("");
  const [editAnswer, setEditAnswer] = useState("");
  const [editContent, setEditContent] = useState("");
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [linkEditId, setLinkEditId] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState("");
  const [open, setOpen] = useState(false);
  // Plantilla elegida (artículo / ubicación / persona): llena la pregunta y deja los campos listos para completar.
  const [template, setTemplate] = useState<KbTemplate | null>(null);
  const pendingMarker = template !== null && (hasPlaceholder(question) || hasPlaceholder(answer));

  function pickTemplate(t: KbTemplate) {
    setTemplate(t);
    setQuestion(t.question);
    setAnswer(templateAnswer(t));
  }

  async function addQa() {
    if (!question.trim() || !answer.trim() || pendingMarker) return;
    // Los campos de la plantilla que no se llenaron no se mandan al agente.
    const finalAnswer = template ? cleanTemplateAnswer(answer, template) : answer;
    if (!finalAnswer) return;
    const res = await fetch("/api/kb", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "qa", question, answer: finalAnswer }),
    }).catch(() => null);
    // Si falló NO se limpia el formulario: la persona no pierde lo que escribió.
    if (!res?.ok) {
      setMediaError("No se pudo guardar. Intenta de nuevo; lo que escribiste sigue aquí.");
      return;
    }
    setMediaError(null);
    setQuestion("");
    setAnswer("");
    setTemplate(null);
    onChanged();
  }

  async function remove(id: string) {
    await fetch(`/api/kb/${id}`, { method: "DELETE" }).catch(() => null);
    onChanged();
  }

  async function sync(id: string) {
    await fetch(`/api/kb/${id}/sync`, { method: "POST" }).catch(() => null);
    onChanged();
  }

  function startEdit(e: KbEntry) {
    setEditingId(e.id);
    setEditQuestion(e.question ?? "");
    setEditAnswer(e.answer ?? "");
    setEditContent(e.content ?? "");
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit(e: KbEntry) {
    const body =
      e.kind === "qa"
        ? { question: editQuestion, answer: editAnswer }
        : { content: editContent };
    const res = await fetch(`/api/kb/${e.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) setEditingId(null);
    onChanged();
  }

  async function uploadMedia(id: string, file: File) {
    setMediaError(null);
    setUploadingId(id);
    try {
      const res = await fetch(`/api/kb/${id}/media`, {
        method: "PUT",
        headers: { "content-type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setMediaError(body?.error?.message ?? "No se pudo subir el archivo");
      }
    } catch {
      setMediaError("No se pudo subir el archivo");
    } finally {
      setUploadingId(null);
      onChanged();
    }
  }

  async function removeMedia(id: string) {
    await fetch(`/api/kb/${id}/media`, { method: "DELETE" }).catch(() => null);
    onChanged();
  }

  async function uploadDoc(id: string, file: File) {
    setMediaError(null);
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
      setMediaError("Solo se admiten archivos PDF");
      return;
    }
    setUploadingId(`${id}-doc`);
    try {
      const res = await fetch(`/api/kb/${id}/doc`, {
        method: "PUT",
        headers: {
          "content-type": "application/pdf",
          "x-file-name": encodeURIComponent(file.name),
        },
        body: file,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setMediaError(body?.error?.message ?? "No se pudo subir el PDF");
      }
    } catch {
      setMediaError("No se pudo subir el PDF");
    } finally {
      setUploadingId(null);
      onChanged();
    }
  }

  async function removeDoc(id: string) {
    await fetch(`/api/kb/${id}/doc`, { method: "DELETE" }).catch(() => null);
    onChanged();
  }

  async function saveAttachments(id: string, attachments: Attachment[]) {
    setMediaError(null);
    const res = await fetch(`/api/kb/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ attachments }),
    }).catch(() => null);
    if (!res?.ok) setMediaError("No se pudieron guardar los adjuntos.");
    onChanged();
  }

  async function saveLink(id: string, url: string) {
    setMediaError(null);
    const res = await fetch(`/api/kb/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ linkUrl: url.trim() }),
    }).catch(() => null);
    if (!res?.ok) setMediaError("Enlace no válido: debe empezar con http:// o https://");
    setLinkEditId(null);
    onChanged();
  }

  const entriesList = (
    <>
          <ul className="space-y-2">
            {entries.map((e) => {
              const isEditing = editingId === e.id;
              const mediaSrc = `/api/kb/${e.id}/media?v=${encodeURIComponent(e.updatedAt)}`;
              const isVideo = e.mediaMime?.startsWith("video/");
              return (
                <li key={e.id} className="space-y-2 rounded-md border p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1 text-sm">
                      {e.kind !== "qa" && e.kind !== "block" && (
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary">{KB_SOURCE_LABEL[e.kind]}</Badge>
                          {e.syncStatus === "error" && (
                            <Badge variant="warning">Error al sincronizar</Badge>
                          )}
                        </div>
                      )}
                      {isEditing ? (
                        e.kind === "qa" ? (
                          <div className="space-y-2">
                            <Input
                              value={editQuestion}
                              onChange={(ev) => setEditQuestion(ev.target.value)}
                              placeholder="Pregunta"
                            />
                            <Textarea
                              value={editAnswer}
                              onChange={(ev) => setEditAnswer(ev.target.value)}
                              rows={2}
                              placeholder="Respuesta"
                            />
                          </div>
                        ) : (
                          <Textarea
                            value={editContent}
                            onChange={(ev) => setEditContent(ev.target.value)}
                            rows={3}
                          />
                        )
                      ) : e.kind === "qa" ? (
                        <>
                          <p className="font-medium">{e.question}</p>
                          <p className="mt-0.5 text-muted-foreground">{e.answer}</p>
                        </>
                      ) : (
                        <>
                          {(e.fileName || e.sourceUrl) && (
                            <p className="truncate font-medium">{e.fileName ?? e.sourceUrl}</p>
                          )}
                          <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap text-muted-foreground">
                            {e.content}
                          </p>
                          {e.syncError && (
                            <p className="mt-0.5 text-xs text-destructive">{e.syncError}</p>
                          )}
                          {e.lastSyncedAt && (
                            <p className="mt-1 text-xs text-text-3">
                              Actualizado {new Date(e.lastSyncedAt).toLocaleString("es-MX")}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {isEditing ? (
                        <>
                          <Button size="sm" onClick={() => void saveEdit(e)}>
                            Guardar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={cancelEdit}>
                            Cancelar
                          </Button>
                        </>
                      ) : (
                        <>
                          {(e.kind === "url" || e.kind === "nocodb") && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Actualizar fuente"
                              onClick={() => void sync(e.id)}
                            >
                              <RotateCcw className="h-4 w-4" />
                            </Button>
                          )}
                          {(e.kind === "qa" || e.kind === "block") && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Editar entrada"
                              onClick={() => startEdit(e)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Eliminar entrada"
                            onClick={() => void remove(e.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {e.kind === "qa" && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-2">
                      {e.mediaMime ? (
                        <>
                          {isVideo ? (
                            <video src={mediaSrc} controls className="h-16 rounded" />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element -- adjunto propio servido por la app, no un dominio remoto que optimizar.
                            <img
                              src={mediaSrc}
                              alt="Adjunto"
                              className="h-16 w-16 rounded object-cover"
                            />
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void removeMedia(e.id)}
                          >
                            <X className="h-4 w-4" /> Quitar
                          </Button>
                        </>
                      ) : (
                        <label className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                          <Upload className="h-3.5 w-3.5" />
                          {uploadingId === e.id ? "Subiendo…" : "Agregar imagen o video"}
                          <input
                            type="file"
                            accept={KB_MEDIA_ACCEPT}
                            className="hidden"
                            onChange={(ev) => {
                              const file = ev.target.files?.[0];
                              if (file) void uploadMedia(e.id, file);
                              ev.target.value = "";
                            }}
                          />
                        </label>
                      )}

                      {e.docName ? (
                        <div className="flex items-center gap-1 text-xs">
                          <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                          <a
                            href={`/api/kb/${e.id}/doc?v=${encodeURIComponent(e.updatedAt)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="max-w-[200px] truncate hover:underline"
                          >
                            {e.docName}
                          </a>
                          <Button size="sm" variant="ghost" onClick={() => void removeDoc(e.id)}>
                            <X className="h-4 w-4" /> Quitar
                          </Button>
                        </div>
                      ) : (
                        <label className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                          <FileText className="h-3.5 w-3.5" />
                          {uploadingId === `${e.id}-doc` ? "Subiendo…" : "Agregar PDF"}
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            className="hidden"
                            onChange={(ev) => {
                              const file = ev.target.files?.[0];
                              if (file) void uploadDoc(e.id, file);
                              ev.target.value = "";
                            }}
                          />
                        </label>
                      )}

                      {linkEditId === e.id ? (
                        <form
                          className="flex items-center gap-1"
                          onSubmit={(ev) => {
                            ev.preventDefault();
                            void saveLink(e.id, linkDraft);
                          }}
                        >
                          <Input
                            autoFocus
                            value={linkDraft}
                            onChange={(ev) => setLinkDraft(ev.target.value)}
                            placeholder="https://…"
                            className="h-7 w-56 text-xs"
                          />
                          <Button size="sm" type="submit">
                            Guardar
                          </Button>
                          <Button
                            size="sm"
                            type="button"
                            variant="ghost"
                            onClick={() => setLinkEditId(null)}
                          >
                            Cancelar
                          </Button>
                        </form>
                      ) : e.linkUrl ? (
                        <div className="flex items-center gap-1 text-xs">
                          <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
                          <a
                            href={e.linkUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="max-w-[220px] truncate hover:underline"
                          >
                            {e.linkUrl}
                          </a>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setLinkDraft(e.linkUrl ?? "");
                              setLinkEditId(e.id);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => void saveLink(e.id, "")}>
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setLinkDraft("");
                            setLinkEditId(e.id);
                          }}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          Agregar enlace (URL)
                        </button>
                      )}
                      <div className="w-full border-t pt-2">
                        <AttachmentsEditor
                          value={parseAttachments(e.attachments)}
                          onChange={(next) => void saveAttachments(e.id, next)}
                        />
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
            {entries.length === 0 && (
              <p className="py-2 text-center text-xs text-muted-foreground">
                {mode === "documentos"
                  ? "Todavía no cargas ningún PDF, CSV ni página: las preguntas y respuestas están en la pestaña Conocimiento."
                  : "Sin entradas todavía: agrega lo que el agente debe saber."}
              </p>
            )}
          </ul>
          <p className="text-xs text-muted-foreground">
            Imagen: PNG, JPEG o WebP, máx. 5 MB. Video: cualquier formato (lo
            comprimimos automáticamente). PDF: máx. 15 MB. Enlace: http(s).
            Cuando el agente use esta respuesta, manda también los adjuntos y
            comparte el enlace.
          </p>
    </>
  );

  if (mode === "documentos") {
    return (
      <div className="w-full space-y-4">
        <KbDocumentsSection nocodbEnabled={nocodbEnabled} onChanged={onChanged} />
        {mediaError && <p className="text-sm text-destructive">{mediaError}</p>}
        <FieldCard
          title={`Fuentes cargadas${entries.length > 0 ? ` (${entries.length})` : ""}`}
          description={
            kbSize
              ? `Aquí solo se listan los PDF, CSV, páginas y tablas que cargaste. El agente las busca por fragmentos: ante cada pregunta lee solo lo relevante, así que pueden ser grandes. Lo que va completo en cada mensaje (la pestaña Conocimiento) suma ${kbSize.chars.toLocaleString("es-MX")} caracteres.`
              : "Aquí solo se listan los PDF, CSV, páginas y tablas que cargaste. El agente las busca por fragmentos: ante cada pregunta lee solo lo relevante. Las preguntas y respuestas están en la pestaña Conocimiento."
          }
          defaultOpen={false}
        >
          {entriesList}
        </FieldCard>
      </div>
    );
  }

  return (
    <div className="w-full">
      <Card>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex w-full items-start justify-between gap-3 p-6 text-left"
        >
          <div>
            <CardTitle>Conocimiento</CardTitle>
            <CardDescription>
              La única fuente de verdad del agente: lo que no está aquí, no lo afirma.
            </CardDescription>
            {kbSize?.warning && (
              <p className="mt-1 text-xs text-warning-text">
                El conocimiento se acerca al límite del contexto del modelo (v1 lo
                inyecta completo en cada turno). Considera depurar entradas.
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {kbSize && (
              <Badge variant={kbSize.warning ? "warning" : "secondary"}>
                {kbSize.chars.toLocaleString("es-MX")} caracteres
              </Badge>
            )}
            <ChevronDown
              className={cn("h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")}
            />
          </div>
        </button>
        {open && (
        <CardContent className="space-y-4">
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">Nueva pregunta / respuesta</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-text-3">Empezar con una plantilla:</span>
              {KB_TEMPLATES.map((t) => (
                <Button
                  key={t.id}
                  type="button"
                  size="sm"
                  variant={template?.id === t.id ? "default" : "outline"}
                  onClick={() => pickTemplate(t)}
                >
                  {t.label}
                </Button>
              ))}
            </div>
            <Input
              placeholder="Pregunta (p. ej. ¿Hacen envíos?)"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <Textarea
              placeholder="Respuesta"
              rows={template ? Math.min(12, template.fields.length + 1) : 2}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
            {pendingMarker && (
              <p className="text-xs text-warning-text">Reemplaza lo que está entre [corchetes] antes de agregar.</p>
            )}
            <Button
              size="sm"
              onClick={() => void addQa()}
              disabled={!question.trim() || !answer.trim() || pendingMarker}
            >
              <Plus className="h-4 w-4" /> Agregar P/R
            </Button>
          </div>

          {mediaError && <p className="text-sm text-destructive">{mediaError}</p>}

          {entriesList}
        </CardContent>
        )}
      </Card>
    </div>
  );
}

/**
 * 019 — Fuentes de conocimiento por documento: PDF, página web y (tras la
 * bandera `NOCODB`) una tabla NocoDB. Cada una se extrae/sincroniza al
 * conectarla y su texto queda en `kb_entry.content`, así que el resto del
 * pipeline (render del prompt, aviso de tamaño) no distingue esta fuente de
 * un bloque libre.
 */
function KbDocumentsSection({
  nocodbEnabled,
  onChanged,
}: {
  nocodbEnabled: boolean;
  onChanged: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const csvInputRef = useRef<HTMLInputElement>(null);
  const [csvUploading, setCsvUploading] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);

  const [url, setUrl] = useState("");
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const [ncBaseUrl, setNcBaseUrl] = useState("");
  const [ncTableId, setNcTableId] = useState("");
  const [ncViewId, setNcViewId] = useState("");
  const [ncToken, setNcToken] = useState("");
  const [ncSearchOnly, setNcSearchOnly] = useState(false);
  const [ncLoading, setNcLoading] = useState(false);
  const [ncError, setNcError] = useState<string | null>(null);

  async function parseError(res: Response, fallback: string) {
    const body = await res.json().catch(() => null);
    return (body?.error?.message as string | undefined) ?? fallback;
  }

  async function uploadPdf(file: File) {
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/kb/upload", { method: "POST", body: form });
      if (!res.ok) {
        setUploadError(await parseError(res, "No se pudo subir el PDF"));
        return;
      }
      onChanged();
    } catch {
      setUploadError("No se pudo subir el PDF");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function uploadCsv(file: File) {
    setCsvUploading(true);
    setCsvError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/kb/csv", { method: "POST", body: form });
      if (!res.ok) {
        setCsvError(await parseError(res, "No se pudo subir el CSV"));
        return;
      }
      onChanged();
    } catch {
      setCsvError("No se pudo subir el CSV");
    } finally {
      setCsvUploading(false);
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  }

  async function addUrl() {
    if (!url.trim()) return;
    setUrlLoading(true);
    setUrlError(null);
    try {
      const res = await fetch("/api/kb/url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      if (!res.ok) {
        setUrlError(await parseError(res, "No se pudo leer la página"));
        return;
      }
      setUrl("");
      onChanged();
    } catch {
      setUrlError("No se pudo leer la página");
    } finally {
      setUrlLoading(false);
    }
  }

  async function connectNocodb() {
    if (!ncBaseUrl.trim() || !ncTableId.trim() || !ncToken.trim()) return;
    setNcLoading(true);
    setNcError(null);
    try {
      const res = await fetch("/api/kb/nocodb", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseUrl: ncBaseUrl.trim(),
          tableId: ncTableId.trim(),
          viewId: ncViewId.trim() || undefined,
          apiToken: ncToken.trim(),
          searchOnly: ncSearchOnly,
        }),
      });
      if (!res.ok) {
        setNcError(await parseError(res, "No se pudo conectar con NocoDB"));
        return;
      }
      setNcBaseUrl("");
      setNcTableId("");
      setNcViewId("");
      setNcToken("");
      setNcSearchOnly(false);
      onChanged();
    } catch {
      setNcError("No se pudo conectar con NocoDB");
    } finally {
      setNcLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <FieldCard
        title="Subir PDF"
        description="Se lee una vez y se parte en fragmentos: el agente busca ahí lo que necesita al contestar (máx. 15 MB)."
        defaultOpen={false}
      >
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            className="text-xs"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadPdf(file);
            }}
          />
          {uploading && <span className="text-xs text-muted-foreground">Leyendo…</span>}
        </div>
        {uploadError && <p className="text-xs text-destructive">{uploadError}</p>}
      </FieldCard>

      <FieldCard
        title="Subir CSV"
        description="Tabla de precios, inventario o preguntas (Excel → Guardar como CSV). Cada fila se convierte en texto para el agente (máx. 2 MB)."
        defaultOpen={false}
      >
        <div className="flex items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="text-xs"
            disabled={csvUploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadCsv(file);
            }}
          />
          {csvUploading && <span className="text-xs text-muted-foreground">Leyendo…</span>}
        </div>
        {csvError && <p className="text-xs text-destructive">{csvError}</p>}
      </FieldCard>

      <FieldCard
        title="Agregar página web"
        description="Lee el texto de una página (p. ej. tus preguntas frecuentes) y lo agrega al conocimiento."
        defaultOpen={false}
      >
        <div className="flex items-center gap-2">
          <Input
            placeholder="https://tunegocio.com/preguntas-frecuentes"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button size="sm" onClick={() => void addUrl()} disabled={urlLoading || !url.trim()}>
            <Plus className="h-4 w-4" /> {urlLoading ? "Leyendo…" : "Agregar"}
          </Button>
        </div>
        {urlError && <p className="text-xs text-destructive">{urlError}</p>}
      </FieldCard>

      {nocodbEnabled && (
        <FieldCard
          title="Conectar NocoDB"
          description="Una tabla externa como fuente de conocimiento."
          defaultOpen={false}
        >
          <div className="space-y-2">
            <Input
              placeholder="URL base (p. ej. https://app.nocodb.com)"
              value={ncBaseUrl}
              onChange={(e) => setNcBaseUrl(e.target.value)}
            />
            <Input
              placeholder="Table ID"
              value={ncTableId}
              onChange={(e) => setNcTableId(e.target.value)}
            />
            <Input
              placeholder="View ID (opcional)"
              value={ncViewId}
              onChange={(e) => setNcViewId(e.target.value)}
            />
            <Input
              type="password"
              placeholder="API token"
              value={ncToken}
              onChange={(e) => setNcToken(e.target.value)}
            />
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={ncSearchOnly}
                onChange={(e) => setNcSearchOnly(e.target.checked)}
              />
              <span>
                Tabla grande (cientos o miles de filas, p. ej. artículos de leyes,
                catálogos extensos): buscar en vivo por cada mensaje en vez de
                precargar todo. Sin esto, tablas de más de ~300 filas quedan
                incompletas.
              </span>
            </label>
            <Button
              size="sm"
              onClick={() => void connectNocodb()}
              disabled={ncLoading || !ncBaseUrl.trim() || !ncTableId.trim() || !ncToken.trim()}
            >
              <Plus className="h-4 w-4" /> {ncLoading ? "Conectando…" : "Conectar"}
            </Button>
            {ncError && <p className="text-xs text-destructive">{ncError}</p>}
          </div>
        </FieldCard>
      )}
    </div>
  );
}
