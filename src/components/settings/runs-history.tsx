"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { STEP_LABEL } from "@/lib/automation-flows";
import { cn } from "@/lib/utils";

export type Run = {
  id: string;
  kind: "flow" | "macro";
  flowId: string | null;
  name: string;
  event: string | null;
  contactName: string | null;
  status: "running" | "waiting" | "ok" | "failed" | "skipped";
  error: string | null;
  resumeAt: string | null;
  startedAt: string;
  log: { step: number; type: string; ok: boolean; note?: string; error?: string }[];
};

const STATUS: Record<Run["status"], { label: string; variant: "success" | "warning" | "destructive" | "secondary" }> = {
  ok: { label: "Terminó", variant: "success" },
  waiting: { label: "Esperando", variant: "warning" },
  running: { label: "En curso", variant: "secondary" },
  failed: { label: "Falló", variant: "destructive" },
  skipped: { label: "No siguió", variant: "secondary" },
};

export function RunList({ runs, empty, showKind = false }: { runs: Run[]; empty: string; showKind?: boolean }) {
  if (runs.length === 0) return <p className="text-sm text-text-3">{empty}</p>;
  return (
    <ul className="space-y-2">
      {runs.map((r) => {
        const st = STATUS[r.status];
        const notes = r.log.filter((l) => l.note || l.error);
        return (
          <li key={r.id} className="rounded-md border bg-background p-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={st.variant}>{st.label}</Badge>
              {showKind && <Badge variant="outline">{r.kind === "macro" ? "Macro" : "Flujo"}</Badge>}
              <span className="font-medium">{r.name}</span>
              {r.contactName && <span className="text-text-3">· {r.contactName}</span>}
              <span className="ml-auto text-xs text-text-3">{new Date(r.startedAt).toLocaleString()}</span>
            </div>
            {r.status === "waiting" && r.resumeAt && (
              <p className="mt-1 text-xs text-text-3">Continúa el {new Date(r.resumeAt).toLocaleString()}</p>
            )}
            {r.error && <p className="mt-1 text-xs text-destructive">{r.error}</p>}
            {notes.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs text-text-3">
                {notes.map((l, i) => (
                  <li key={i}>
                    {STEP_LABEL[l.type as keyof typeof STEP_LABEL] ?? l.type}: {l.error ?? l.note}
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type Filter = "all" | "flow" | "macro";

/** Todo lo que han hecho los flujos y las macros, lo más nuevo primero (se conserva 30 días). */
export function RunsHistory() {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async () => {
    const r = await fetch("/api/automations/runs?limit=100")
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null);
    setRuns((r?.runs as Run[] | undefined) ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = (runs ?? []).filter((r) => filter === "all" || r.kind === filter);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Historial</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["all", "Todo"],
              ["flow", "Flujos"],
              ["macro", "Macros"],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              aria-pressed={filter === id}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold",
                filter === id ? "border-brand bg-brand text-brand-fg" : "text-text-2 hover:bg-secondary"
              )}
            >
              {label}
            </button>
          ))}
          <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> Actualizar
          </Button>
        </div>
        {runs === null ? (
          <p className="text-sm text-text-3">Cargando…</p>
        ) : (
          <RunList runs={shown} empty="Todavía no hay corridas." showKind />
        )}
      </CardContent>
    </Card>
  );
}
