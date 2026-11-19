"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STEP_LABEL, flowIssues, type FlowStep } from "@/lib/automation-flows";

type Macro = { id: string; name: string; steps: FlowStep[] };
type LogEntry = { step: number; type: string; ok: boolean; note?: string; error?: string };

/** Una vez por página: el botón del compositor solo aparece si el negocio tiene macros completas. */
let cache: Promise<Macro[]> | null = null;
export function loadMacros(force = false): Promise<Macro[]> {
  if (!cache || force) {
    cache = fetch("/api/automations/macros")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { macros?: Macro[] } | null) => (d?.macros ?? []).filter((m) => flowIssues({ conditions: [], steps: m.steps }).length === 0))
      .catch(() => []);
  }
  return cache;
}

/** Lanzar una macro sobre el chat abierto: los pasos salen en orden, a nombre de quien la pulsa. */
export function MacroPicker({
  conversationId,
  onClose,
  onDone,
}: {
  conversationId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [macros, setMacros] = useState<Macro[] | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [result, setResult] = useState<{ name: string; ok: boolean; error: string | null; log: LogEntry[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void loadMacros(true).then((m) => {
      if (alive) setMacros(m);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function run(m: Macro) {
    setRunningId(m.id);
    setErr(null);
    const res = await fetch(`/api/conversations/${conversationId}/macro`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ macroId: m.id }),
    }).catch(() => null);
    setRunningId(null);
    const body = (await res?.json().catch(() => null)) as
      | { status: string; error: string | null; log: LogEntry[] }
      | { error?: { message?: string } }
      | null;
    // Una macro que se detuvo a medias responde 422 CON su registro: lo que ya salió está en el chat.
    if (!body || !("log" in body)) {
      const e = body && "error" in body ? body.error : undefined;
      setErr((typeof e === "object" && e?.message) || "No se pudo lanzar la macro");
      return;
    }
    onDone();
    setResult({
      name: m.name,
      ok: body.status !== "failed",
      error: typeof body.error === "string" ? body.error : null,
      log: body.log,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[85dvh] w-full max-w-md flex-col gap-3 rounded-lg border bg-card p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Macros"
      >
        <div className="flex items-start">
          <div className="flex-1">
            <p className="font-semibold uppercase">Macros</p>
            <p className="text-sm text-text-3">Una serie de pasos con un clic, sobre este chat.</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-text-3 hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {result ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            <p className={`text-sm font-medium ${result.ok ? "" : "text-destructive"}`}>
              {result.ok ? `Listo: «${result.name}»` : `«${result.name}» se detuvo`}
            </p>
            <ul className="space-y-1 text-sm">
              {result.log.map((l, i) => (
                <li key={i} className="flex items-start gap-2">
                  {l.ok ? (
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-success-text" />
                  ) : (
                    <X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  )}
                  <span>
                    {STEP_LABEL[l.type as keyof typeof STEP_LABEL] ?? l.type}
                    {(l.note || l.error) && (
                      <span className={`block text-xs ${l.error ? "text-destructive" : "text-text-3"}`}>
                        {l.error ?? l.note}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <Button type="button" size="sm" onClick={onClose}>
                Cerrar
              </Button>
            </div>
          </div>
        ) : macros === null ? (
          <p className="text-sm text-text-3">Cargando…</p>
        ) : macros.length === 0 ? (
          <p className="text-sm text-text-3">
            Aún no hay macros completas. Se crean en Inteligencia → Automatizaciones.
          </p>
        ) : (
          <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {macros.map((m) => (
              <li key={m.id} className="flex items-center gap-2 rounded-md border p-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{m.name}</span>
                  <span className="block truncate text-xs text-text-3">
                    {m.steps.map((s) => STEP_LABEL[s.type]).join(" → ")}
                  </span>
                </span>
                <Button type="button" size="sm" disabled={runningId !== null} onClick={() => void run(m)}>
                  {runningId === m.id ? "Ejecutando…" : "Ejecutar"}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {err && <p className="text-sm text-destructive">{err}</p>}
      </div>
    </div>
  );
}
