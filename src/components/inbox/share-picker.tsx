"use client";

import { useEffect, useState } from "react";
import { SendPreviewBubble, type SendPreviewData } from "@/components/inbox/send-preview";
import { Button } from "@/components/ui/button";

type Options = {
  locations: { id: string; name: string; address: string | null; hasLink: boolean }[];
  profiles: { userId: string; name: string; title: string | null }[];
  answers?: { id: string; question: string; hasMedia: boolean }[];
};

type ShareType = "location" | "profile" | "answer";

/** Una vez por página: el botón del compositor solo aparece si hay algo que compartir. */
let cache: Promise<Options | null> | null = null;
export function loadShareOptions(force = false): Promise<Options | null> {
  if (!cache || force) {
    cache = fetch("/api/conversations/-/share")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Options | null) => d)
      .catch(() => null);
  }
  return cache;
}

/** Compartir con el cliente, a mano: un lugar dado de alta (con su mapa) o el perfil de alguien del equipo. */
export function SharePicker({
  conversationId,
  onClose,
  onSent,
  answersOnly = false,
  initialAnswer,
}: {
  conversationId: string;
  onClose: () => void;
  onSent: () => void;
  /** Abre directo en las respuestas del Conocimiento (con buscador), sin las pestañas de lugares y perfiles. */
  answersOnly?: boolean;
  /** Respuesta ya elegida (un atajo del compositor): abre directo en su vista previa. */
  initialAnswer?: { id: string; name: string };
}) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [tab, setTab] = useState<ShareType>(answersOnly ? "answer" : "location");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Lo elegido y cómo se verá: se manda DESPUÉS de revisarlo.
  const [sel, setSel] = useState<{ type: ShareType; id: string; name: string } | null>(null);
  const [preview, setPreview] = useState<SendPreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadShareOptions(true).then((r) => {
      if (!alive) return;
      const o = r ?? { locations: [], profiles: [], answers: [] };
      setOpts(o);
      if (!answersOnly && o.locations.length === 0) setTab(o.profiles.length > 0 ? "profile" : (o.answers?.length ?? 0) > 0 ? "answer" : "location");
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialAnswer) void choose("answer", initialAnswer.id, initialAnswer.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function choose(type: ShareType, id: string, name: string) {
    setSel({ type, id, name });
    setPreview(null);
    setErr(null);
    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/share/preview`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, id }),
      });
      const d = (await res.json().catch(() => null)) as {
        preview?: SendPreviewData;
        message?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok || !d?.preview) {
        setErr(d?.error?.message ?? d?.message ?? "No se pudo armar la vista previa");
        return;
      }
      setPreview(d.preview);
    } finally {
      setLoadingPreview(false);
    }
  }

  async function send(type: ShareType, id: string) {
    setBusyId(id);
    setErr(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/share`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, id }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => null)) as { message?: string; error?: { message?: string } } | null;
        setErr(d?.error?.message ?? d?.message ?? "No se pudo enviar");
        return;
      }
      onSent();
      onClose();
    } finally {
      setBusyId(null);
    }
  }

  const needle = query.trim().toLowerCase();
  const answers = (opts?.answers ?? []).filter((a) => !needle || a.question.toLowerCase().includes(needle));
  const list = tab === "location" ? (opts?.locations ?? []) : tab === "profile" ? (opts?.profiles ?? []) : answers;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[85dvh] w-full max-w-md flex-col gap-3 rounded-lg border bg-card p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Compartir"
      >
        <div className="flex items-start">
          <div className="flex-1">
            <p className="font-semibold uppercase">{answersOnly ? "Respuestas rápidas" : "Compartir con el cliente"}</p>
            <p className="text-sm text-text-3">
              {answersOnly
                ? "Elige una respuesta del Conocimiento: la ves como le llegará (con su video o archivos) y la mandas."
                : "Un lugar, el perfil de alguien del equipo o una respuesta del Conocimiento (con su video o archivos)."}
            </p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-text-3 hover:text-foreground">
            ✕
          </button>
        </div>
        {answersOnly && !sel && (
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar una respuesta…"
            className="w-full rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
          />
        )}
        <div className={`flex gap-1 rounded-md bg-secondary p-1 text-sm ${sel || answersOnly ? "hidden" : ""}`}>
          {(["location", "profile", "answer"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`flex-1 rounded px-2 py-1 font-medium ${tab === t ? "bg-card shadow-sm" : "text-text-3"}`}
            >
              {t === "location" ? `Ubicaciones (${opts?.locations.length ?? 0})` : t === "profile" ? `Perfiles (${opts?.profiles.length ?? 0})` : `Respuestas (${opts?.answers?.length ?? 0})`}
            </button>
          ))}
        </div>
        {sel ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            <p className="text-sm font-medium">{sel.name}</p>
            <SendPreviewBubble preview={preview} loading={loadingPreview} />
            {err && <p className="text-sm text-destructive">{err}</p>}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => setSel(null)}>
                Atrás
              </Button>
              <Button size="sm" disabled={busyId !== null || !preview} onClick={() => void send(sel.type, sel.id)}>
                {busyId ? "Enviando…" : "Enviar al cliente"}
              </Button>
            </div>
          </div>
        ) : (
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {opts === null && <p className="py-4 text-center text-sm text-text-3">Cargando…</p>}
          {opts !== null && list.length === 0 && (
            <p className="py-4 text-center text-sm text-text-3">
              {tab === "location" ? "No hay lugares dados de alta (Ajustes → Agenda)." : tab === "profile" ? "Nadie se muestra a clientes todavía." : needle ? "Ninguna respuesta coincide con la búsqueda." : "No hay respuestas en el Conocimiento (Agente de IA → Conocimiento)."}
            </p>
          )}
          {tab === "location" &&
            opts?.locations.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => void choose("location", l.id, l.name)}
                className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-secondary disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{l.name}</span>
                  <span className="block truncate text-xs text-text-3">
                    {l.address ?? "Sin dirección"}
                    {!l.hasLink ? " · sin mapa" : ""}
                  </span>
                </span>
                <span className="text-xs text-brand">Ver y enviar</span>
              </button>
            ))}
          {tab === "profile" &&
            opts?.profiles.map((p) => (
              <button
                key={p.userId}
                type="button"
                onClick={() => void choose("profile", p.userId, p.name)}
                className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-secondary disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.name}</span>
                  {p.title && <span className="block truncate text-xs text-text-3">{p.title}</span>}
                </span>
                <span className="text-xs text-brand">Ver y enviar</span>
              </button>
            ))}
          {tab === "answer" &&
            answers.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => void choose("answer", a.id, a.question)}
                className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-secondary disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{a.question}</span>
                  {a.hasMedia && <span className="block truncate text-xs text-text-3">Con video, imagen o archivos</span>}
                </span>
                <span className="text-xs text-brand">Ver y enviar</span>
              </button>
            ))}
        </div>
        )}
        {!sel && err && <p className="text-sm text-destructive">{err}</p>}
        {!sel && (
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
