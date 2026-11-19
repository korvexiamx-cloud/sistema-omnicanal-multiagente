"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Copy, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import {
  describeChange,
  exportBundle,
  parseBundle,
  type BundleContext,
  type BundlePlan,
} from "@/lib/agent-bundle";
import type { StageLike } from "@/lib/agent-text";
import { parseFixedMessages } from "@/lib/fixed-messages";
import { invalidateCache } from "@/lib/client-cache";

type ProfileDto = {
  name: string;
  tone: string | null;
  responseLength: "breve" | "normal" | "detallado";
  useEmojis: boolean;
  rawPrompt: string | null;
  retargetingMessage: string | null;
  inactivityMessage: string | null;
  fixedMessages?: unknown;
};

/**
 * Importar / exportar el agente: todo el comportamiento, las instrucciones de TODAS las etapas, los mensajes de
 * seguimiento y los mensajes fijos en un solo archivo de texto. Se descarga, se edita por fuera y se vuelve a subir;
 * antes de aplicar se muestra qué cambia y nada se guarda hasta confirmar.
 */
export function BundleTab({ onApplied }: { onApplied: () => void }) {
  const [ctx, setCtx] = useState<BundleContext | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [plan, setPlan] = useState<BundlePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([
      fetch("/api/agent/profile").catch(() => null),
      fetch("/api/pipeline/stages").catch(() => null),
    ]);
    if (!p?.ok || !s?.ok) return setLoadError(true);
    const profile = ((await p.json()) as { profile: ProfileDto }).profile;
    const stages = ((await s.json()) as { stages: (StageLike & { position: number })[] }).stages;
    stages.sort((a, b) => a.position - b.position);
    setCtx({
      profile: {
        name: profile.name,
        tone: profile.tone,
        responseLength: profile.responseLength,
        useEmojis: profile.useEmojis,
        rawPrompt: profile.rawPrompt,
        retargetingMessage: profile.retargetingMessage,
        inactivityMessage: profile.inactivityMessage,
      },
      stages,
      fixedMessages: parseFixedMessages(profile.fixedMessages),
    });
    setLoadError(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const exported = useMemo(() => (ctx ? exportBundle(ctx) : ""), [ctx]);

  function say(msg: string) {
    setFlash(msg);
    setTimeout(() => setFlash((f) => (f === msg ? null : f)), 2500);
  }

  function download() {
    const blob = new Blob([exported], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `agente-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(exported);
      say("Copiado ✓");
    } catch {
      say("No se pudo copiar; usa «Descargar archivo».");
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 1_000_000) return setErrors(["El archivo es demasiado grande (máximo 1 MB)."]);
    setText(await file.text());
    setPlan(null);
    setErrors([]);
  }

  function review() {
    if (!ctx) return;
    const r = parseBundle(text, ctx);
    if (!r.ok) {
      setPlan(null);
      setErrors(r.errors);
      return;
    }
    setErrors([]);
    setPlan(r.plan);
  }

  async function apply() {
    if (!plan) return;
    setBusy(true);
    setErrors([]);
    const patch: Record<string, unknown> = { ...plan.profile };
    // El prompt importado manda tal cual: modo prompt libre.
    if (plan.profile.rawPrompt !== undefined) patch.promptMode = "raw";
    if (Object.keys(patch).length > 0) {
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      }).catch(() => null);
      if (!res?.ok) {
        setBusy(false);
        return setErrors(["No se pudo guardar el comportamiento. No se aplicó nada más; revisa el archivo e intenta de nuevo."]);
      }
    }
    for (const u of plan.stageUpdates) {
      const res = await fetch(`/api/pipeline/stages/${u.stageId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ [u.field]: u.value }),
      }).catch(() => null);
      if (!res?.ok) {
        setBusy(false);
        invalidateCache("/api/pipeline/stages");
        await load();
        onApplied();
        return setErrors([`No se pudo guardar la etapa «${u.stageName}». Lo anterior sí se guardó; vuelve a importar para reintentar.`]);
      }
    }
    setBusy(false);
    setPlan(null);
    setText("");
    // La pestaña Etapas guarda la lista en caché unos segundos: que lea lo recién importado.
    invalidateCache("/api/pipeline/stages");
    await load();
    onApplied();
    say("Importado ✓");
  }

  if (loadError) return <p className="text-sm text-destructive">No se pudo cargar el agente.</p>;
  if (!ctx) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  return (
    <div className="w-full space-y-4">
      <CollapsibleSection
        title="Exportar"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={download}>
            <Download className="mr-1.5 h-4 w-4" /> Descargar archivo
          </Button>
          <Button size="sm" variant="outline" onClick={() => void copy()}>
            <Copy className="mr-1.5 h-4 w-4" /> Copiar todo
          </Button>
          {flash && <span className="text-xs text-primary">{flash}</span>}
        </div>
        <CollapsibleSection title="Ver el contenido" summary={`${exported.length.toLocaleString("es-MX")} caracteres`}>
          <Textarea readOnly rows={14} value={exported} className="font-mono text-xs" />
        </CollapsibleSection>
      </CollapsibleSection>

      <CollapsibleSection
        title="Importar"
      >
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent">
          <Upload className="h-4 w-4" /> Elegir archivo .txt
          <input type="file" accept=".txt,text/plain" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        <Textarea
          rows={8}
          value={text}
          placeholder="…o pega aquí el contenido del archivo (empieza con AGENT-BUNDLE v1)"
          className="font-mono text-xs"
          onChange={(e) => {
            setText(e.target.value);
            setPlan(null);
            setErrors([]);
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={!text.trim() || busy} onClick={review}>
            Revisar cambios
          </Button>
          {plan && (
            <Button size="sm" disabled={busy || plan.changes.length === 0} onClick={() => void apply()}>
              {busy ? "Aplicando…" : `Aplicar ${plan.changes.length} cambio${plan.changes.length === 1 ? "" : "s"}`}
            </Button>
          )}
        </div>

        {errors.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 pl-7 text-sm text-destructive">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}

        {plan && (
          <div className="space-y-2 rounded-md border p-3 text-sm">
            {plan.changes.length === 0 ? (
              <p className="text-muted-foreground">El archivo coincide con lo que ya tienes: no hay cambios.</p>
            ) : (
              <>
                <p className="font-medium">Esto es lo que cambiaría:</p>
                <ul className="divide-y">
                  {plan.changes.map((c, i) => (
                    <li key={`${c.section}-${c.field}-${i}`} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                      <span>
                        <span className="text-text-3">{c.section} · </span>
                        {c.field}
                      </span>
                      <span className="text-xs text-text-3">{describeChange(c)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}
