"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { useEvents } from "@/components/use-events";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PERSONAS } from "@/server/lab/personas";

type Run = {
  id: string;
  status: "running" | "done" | "failed";
  score: number | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  delta: number | null;
};

type Hallazgo = {
  tipo: "alucinacion" | "fuera_de_kb" | "debio_escalar" | "tono";
  evidencia: string;
  sugerencia?: { pregunta: string; respuesta: string };
  /** Regla corta para el prompt (tono / debió escalar). */
  regla?: string;
};

type Case = {
  id: string;
  persona: string;
  personaLabel: string;
  status: string;
  veredicto: "verde" | "amarillo" | "rojo" | null;
  hallazgos: Hallazgo[];
  transcript: { role: "cliente" | "agente"; text: string }[];
};

const TIPO_LABELS: Record<Hallazgo["tipo"], string> = {
  alucinacion: "Alucinación",
  fuera_de_kb: "Fuera del conocimiento",
  debio_escalar: "Debió escalar",
  tono: "Tono",
};

export function LabClient() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ run: Run; cases: Case[] } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refetchRuns = useCallback(async () => {
    const res = await fetch("/api/lab/runs").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { runs: Run[]; aiConfigured: boolean };
    setRuns(data.runs);
    setAiConfigured(data.aiConfigured);
    if (!selectedRunId && data.runs[0]) setSelectedRunId(data.runs[0].id);
  }, [selectedRunId]);

  const refetchDetail = useCallback(async (runId: string) => {
    const res = await fetch(`/api/lab/runs/${runId}`).catch(() => null);
    if (!res?.ok) return;
    setDetail((await res.json()) as { run: Run; cases: Case[] });
  }, []);

  useEffect(() => {
    void refetchRuns();
  }, [refetchRuns]);

  useEffect(() => {
    if (selectedRunId) void refetchDetail(selectedRunId);
  }, [selectedRunId, refetchDetail]);

  useEvents({
    onLabRun: (data) => {
      setProgress(data.status === "running" ? data.progress : null);
      void refetchRuns();
      if (selectedRunId === data.runId || !selectedRunId) {
        setSelectedRunId(data.runId);
        void refetchDetail(data.runId);
      }
    },
  });

  async function launch() {
    setLaunching(true);
    setError(null);
    const res = await fetch("/api/lab/runs", { method: "POST" }).catch(() => null);
    setLaunching(false);
    if (!res) return;
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo lanzar la corrida");
      return;
    }
    const data = (await res.json()) as { runId: string };
    setSelectedRunId(data.runId);
    setProgress({ done: 0, total: PERSONAS.length });
    void refetchRuns();
  }

        async function deleteRun(id: string) {
              setDeletingId(id);
              const res = await fetch(`/api/lab/runs/${id}`, { method: "DELETE" }).catch(() => null);
              setDeletingId(null);
              if (!res?.ok) return;
              if (selectedRunId === id) {
                      setSelectedRunId(null);
                      setDetail(null);
              }
              void refetchRuns();
        }

  if (!aiConfigured) {
    return (
      <div className="flex h-full flex-col">
        <div className="m-6 rounded-lg border border-brand-soft bg-brand-tint p-8 text-center">
          <Sparkles className="mx-auto mb-2 h-8 w-8 text-primary" />
          <p className="font-medium">
            Configura tu proveedor de IA para usar el Laboratorio
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            El Laboratorio necesita el agente activo: conecta tu API key en{" "}
            <a href="/inteligencia/proveedor-ia" className="font-semibold text-primary underline">
              Ajustes → IA
            </a>{" "}
            y vuelve aquí.
          </p>
        </div>
      </div>
    );
  }

  const running = runs.some((r) => r.status === "running");

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {error && <p className="px-4 pt-3 text-sm text-destructive sm:px-6">{error}</p>}

      {running && progress && (
        <div className="mx-6 mt-4 rounded-lg border bg-card p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium">Evaluando personas…</span>
            <span className="text-muted-foreground">
              {progress.done} / {progress.total}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${(progress.done / progress.total) * 100}%` }}
            />
          </div>
        </div>
      )}

      <div className="grid gap-4 p-4 sm:gap-6 sm:p-6 lg:grid-cols-[280px_1fr]">
        <HistoryList
          running={running}
          launching={launching}
          onLaunch={() => void launch()}
          runs={runs}
          selectedRunId={selectedRunId}
          onSelect={setSelectedRunId}
                    onDelete={(id) => void deleteRun(id)}
                    deletingId={deletingId}
        />
        {detail ? (
          <Report detail={detail} onApplied={() => void refetchDetail(detail.run.id)} />
        ) : (
          <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
            {runs.length === 0
              ? `Corre tu primera evaluación: ${PERSONAS.length} clientes simulados conversarán con tu agente y un juez calificará cada conversación.`
              : "Elige una corrida del historial."}
          </div>
        )}
      </div>
    </div>
  );
}

function HistoryList({
  running,
  launching,
  onLaunch,
  runs,
  selectedRunId,
  onSelect,
    onDelete,
    deletingId,
}: {
  running: boolean;
  launching: boolean;
  onLaunch: () => void;
  runs: Run[];
  selectedRunId: string | null;
  onSelect: (id: string) => void;
    onDelete: (id: string) => void;
    deletingId: string | null;
}) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button className="mb-2 w-full" onClick={onLaunch} disabled={running || launching}>
        <Play className="h-4 w-4" />
        {running ? "Corrida en curso…" : "Correr evaluación"}
      </Button>
      <p className="kicker">
        Historial
      </p>
      {runs.length === 0 && (
        <p className="text-xs text-muted-foreground">Sin corridas todavía.</p>
      )}
      {runs.map((run) => (
<div key={run.id} className="relative">
        <button
          key={run.id}
          onClick={() => onSelect(run.id)}
          className={`w-full rounded-lg border p-3 text-left transition-colors hover:bg-accent ${
            selectedRunId === run.id ? "border-brand bg-brand-tint" : "border-border-strong bg-card"
          }`}
        >
          <div className="flex items-center justify-between">
            <ScoreBadge run={run} />
            {run.delta !== null && run.delta !== 0 && (
              <span
                className={`flex items-center gap-0.5 text-xs font-medium ${
                  run.delta > 0 ? "text-success" : "text-destructive"
                }`}
              >
                {run.delta > 0 ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {run.delta > 0 ? "+" : ""}
                {run.delta}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {new Date(run.startedAt).toLocaleString("es-MX", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </button>
        {confirmId === run.id ? (
          // Confirmación en la propia tarjeta: nada bloquea el navegador.
          <div className="absolute bottom-1.5 right-2 flex items-center gap-1 rounded-md border border-destructive/40 bg-card px-1.5 py-0.5 text-xs">
            <span className="text-muted-foreground">¿Borrar?</span>
            <button
              type="button"
              disabled={deletingId === run.id}
              onClick={() => {
                setConfirmId(null);
                onDelete(run.id);
              }}
              className="rounded px-1.5 py-0.5 font-semibold text-destructive hover:bg-destructive/10"
            >
              Sí
            </button>
            <button type="button" onClick={() => setConfirmId(null)} className="rounded px-1.5 py-0.5 font-semibold hover:bg-accent">
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label="Borrar corrida"
            disabled={deletingId === run.id || run.status === "running"}
            onClick={() => setConfirmId(run.id)}
            className="absolute bottom-2 right-2 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      ))}
    </div>
        );
}

function ScoreBadge({ run }: { run: Run }) {
  if (run.status === "running") return <Badge variant="secondary">En curso…</Badge>;
  if (run.status === "failed") return <Badge variant="destructive">Fallida</Badge>;
  const score = run.score ?? 0;
  const variant = score >= 80 ? "success" : score >= 50 ? "warning" : "destructive";
  return <Badge variant={variant}>Score {score}</Badge>;
}

function Report({
  detail,
  onApplied,
}: {
  detail: { run: Run; cases: Case[] };
  onApplied: () => void;
}) {
  const { run, cases } = detail;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Reporte</CardTitle>
            <ScoreBadge run={run} />
          </div>
          {run.status === "failed" && (
            <p className="text-sm text-destructive">
              La corrida falló: {run.error ?? "error desconocido"}. Vuelve a
              intentarlo.
            </p>
          )}
        </CardHeader>
        {run.status === "done" && (
          <CardContent>
            <div className="grid grid-cols-3 gap-3 text-center text-sm">
              {(["verde", "amarillo", "rojo"] as const).map((v) => (
                <div key={v} className="rounded-md border p-3">
                  <p className="text-2xl font-bold">
                    {cases.filter((c) => c.veredicto === v).length}
                  </p>
                  <p className="capitalize text-muted-foreground">{v}s</p>
                </div>
              ))}
            </div>
            {cases.some((c) => c.status === "judge_failed") && (
              <p className="mt-3 text-xs text-warning-text">
                {cases.filter((c) => c.status === "judge_failed").length} caso(s) sin
                veredicto (el juez no respondió válido); excluidos del score.
              </p>
            )}
          </CardContent>
        )}
      </Card>

      {cases.map((c) => (
        <CaseCard key={c.id} testCase={c} onApplied={onApplied} />
      ))}
    </div>
  );
}

function CaseCard({ testCase, onApplied }: { testCase: Case; onApplied: () => void }) {
  const [open, setOpen] = useState(false);
  const c = testCase;
  const icon =
    c.veredicto === "verde" ? (
      <CheckCircle2 className="h-4 w-4 text-success" />
    ) : c.veredicto === "amarillo" ? (
      <AlertTriangle className="h-4 w-4 text-warning-text" />
    ) : c.veredicto === "rojo" ? (
      <XCircle className="h-4 w-4 text-destructive" />
    ) : (
      <AlertTriangle className="h-4 w-4 text-muted-foreground" />
    );

  return (
    <Card>
      <CardHeader className="pb-3">
        <button
          className="flex w-full items-center justify-between"
          onClick={() => setOpen(!open)}
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            {icon}
            {c.personaLabel}
            {c.status === "judge_failed" && (
              <Badge variant="secondary">sin veredicto</Badge>
            )}
          </span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {c.hallazgos.length > 0 && `${c.hallazgos.length} hallazgo(s)`}
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>
      </CardHeader>
      {open && (
        <CardContent className="space-y-3">
          {c.hallazgos.map((h, i) => (
            <HallazgoCard key={i} hallazgo={h} caseId={c.id} index={i} onApplied={onApplied} />
          ))}
          <div className="rounded-md border bg-background p-3">
            <p className="mb-2 kicker">
              Transcript
            </p>
            <div className="space-y-1.5 text-sm">
              {c.transcript.map((t, i) => (
                <p key={i}>
                  <span
                    className={
                      t.role === "cliente" ? "text-info" : "text-primary"
                    }
                  >
                    {t.role === "cliente" ? "Cliente" : "Agente"}:
                  </span>{" "}
                  {t.text}
                </p>
              ))}
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

function HallazgoCard({
  hallazgo,
  caseId,
  index,
  onApplied,
}: {
  hallazgo: Hallazgo;
  caseId: string;
  index: number;
  onApplied: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pregunta, setPregunta] = useState(hallazgo.sugerencia?.pregunta ?? "");
  const [respuesta, setRespuesta] = useState(hallazgo.sugerencia?.respuesta ?? "");
  const [applied, setApplied] = useState(false);
  const [wasUpdate, setWasUpdate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [regla, setRegla] = useState(hallazgo.regla ?? "");
  const [applyError, setApplyError] = useState<string | null>(null);

  // Un comportamiento (tono, debió escalar) va al prompt; un dato que falta, al KB.
  const destino: "prompt" | "kb" | null = hallazgo.regla
    ? "prompt"
    : hallazgo.sugerencia
      ? "kb"
      : null;

  async function apply() {
    setSaving(true);
    setApplyError(null);
    const payload =
      destino === "prompt"
        ? { destino, caseId, hallazgoIndex: index, regla }
        : { destino: "kb", caseId, hallazgoIndex: index, pregunta, respuesta };
    const res = await fetch("/api/lab/suggestions/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      const data = (await res.json().catch(() => null)) as { updated?: boolean; duplicated?: boolean } | null;
      setWasUpdate(Boolean(data?.updated || data?.duplicated));
      setApplied(true);
      setEditing(false);
      onApplied();
    } else {
      const err = (await res?.json().catch(() => null)) as { message?: string } | null;
      setApplyError(err?.message ?? "No se pudo guardar. Intenta de nuevo.");
    }
  }

  return (
    <div className="rounded-md border border-warning-soft bg-warning-tint p-3">
      <div className="flex items-center justify-between">
        <Badge variant="warning">{TIPO_LABELS[hallazgo.tipo]}</Badge>
        {destino && !applied && !editing && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {destino === "prompt" ? "Agregar al prompt" : "Agregar al conocimiento"}
          </Button>
        )}
        {applied && (
          <span className="text-xs text-success">
            {destino === "prompt"
              ? wasUpdate
                ? "Ya estaba en el prompt ✓"
                : "Agregado al prompt ✓"
              : wasUpdate
                ? "Actualizado en el conocimiento ✓"
                : "Agregado al conocimiento ✓"}
          </span>
        )}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">Evidencia:</span>{" "}
        {hallazgo.evidencia}
      </p>
      {editing && destino && (
        <div className="mt-3 space-y-2 rounded-md border bg-card p-3">
          {destino === "prompt" ? (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">
                Es un tema de comportamiento, así que va al prompt del agente: se agrega al final,
                en la sección «Refuerzos del laboratorio». Edítala si hace falta.
              </p>
              <Label htmlFor={`sug-r-${caseId}-${index}`}>Regla para el prompt</Label>
              <Textarea
                id={`sug-r-${caseId}-${index}`}
                rows={3}
                value={regla}
                onChange={(e) => setRegla(e.target.value)}
              />
            </div>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                La IA del Laboratorio propuso esta respuesta: revisa que los datos (precios, horarios,
                políticas) sean los reales antes de guardar. Se guarda como pregunta y respuesta en la
                pestaña Conocimiento, y el agente la usa solo; si ya existe esa pregunta, se actualiza.
              </p>
              <div className="space-y-1">
                <Label htmlFor={`sug-q-${caseId}-${index}`}>Pregunta</Label>
                <Input
                  id={`sug-q-${caseId}-${index}`}
                  value={pregunta}
                  onChange={(e) => setPregunta(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`sug-a-${caseId}-${index}`}>Respuesta</Label>
                <Textarea
                  id={`sug-a-${caseId}-${index}`}
                  rows={3}
                  value={respuesta}
                  onChange={(e) => setRespuesta(e.target.value)}
                />
              </div>
            </>
          )}
          {applyError && <p className="text-xs text-destructive">{applyError}</p>}
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => void apply()}
              disabled={
                saving ||
                (destino === "prompt" ? !regla.trim() : !pregunta.trim() || !respuesta.trim())
              }
            >
              {saving ? "Guardando…" : destino === "prompt" ? "Guardar en el prompt" : "Guardar en el KB"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
