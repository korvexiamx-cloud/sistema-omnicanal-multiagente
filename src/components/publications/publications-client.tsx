"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, ExternalLink, Facebook, ImagePlus, Instagram, Loader2, RotateCcw, Send, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  DESTINATION_DETAIL,
  DESTINATION_LABEL,
  destinationNeedsMedia,
  destinationPlatform,
  PUBLICATION_DESTINATIONS,
  PUBLICATION_IMAGE_MIMES,
  PUBLICATION_STATUS_LABEL,
  PUBLICATION_TEXT_MAX,
  PUBLICATION_VIDEO_MIMES,
  TARGET_STATUS_LABEL,
  type PublicationConnectionsDto,
  type PublicationDestination,
  type PublicationDto,
  type PublicationStatus,
  type TargetStatus,
} from "@/lib/publications";
import { cn } from "@/lib/utils";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Uploaded = { id: string; kind: "image" | "video"; name: string; previewUrl: string };

const STATUS_VARIANT: Record<PublicationStatus, "success" | "warning" | "destructive" | "secondary"> = {
  scheduled: "secondary",
  publishing: "warning",
  published: "success",
  partial: "warning",
  failed: "destructive",
};
const TARGET_VARIANT: Record<TargetStatus, "success" | "warning" | "destructive" | "secondary"> = {
  pending: "secondary",
  publishing: "warning",
  published: "success",
  failed: "destructive",
};

function fmt(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : "";
}

/** Valor para <input type="datetime-local"> en hora local, mínimo 5 minutos adelante. */
function defaultSchedule(): string {
  const d = new Date(Date.now() + 10 * 60_000);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function PublicationsClient({ canPublish }: Readonly<{ canPublish: boolean }>) {
  const [connections, setConnections] = useState<PublicationConnectionsDto | null>(null);
  const [items, setItems] = useState<PublicationDto[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [text, setText] = useState("");
  const [media, setMedia] = useState<Uploaded | null>(null);
  const [uploading, setUploading] = useState(false);
  const [selected, setSelected] = useState<Set<PublicationDestination>>(new Set());
  const [schedule, setSchedule] = useState(false);
  const [when, setWhen] = useState(defaultSchedule);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/publications", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { publications: PublicationDto[]; connections: PublicationConnectionsDto };
    setItems(data.publications);
    setConnections(data.connections);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Mientras algo se esté publicando, se refresca solo.
  const busy = items.some((p) => p.status === "publishing");
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [busy, load]);

  function availability(d: PublicationDestination): string | null {
    const c = connections?.[destinationPlatform(d)];
    const name = destinationPlatform(d) === "facebook" ? "Facebook" : "Instagram";
    if (!c?.connected) return `Conecta ${name} en Ajustes → Canales`;
    if (!c.direct) return `${name} debe estar conectado directo con Meta`;
    if (c.needsReconnect) return `Reconecta ${name} en Ajustes → Canales`;
    return null;
  }

  // Sin ningún canal listo no hay a dónde publicar: el formulario queda bloqueado (texto, foto y programación).
  const noChannel = connections !== null && PUBLICATION_DESTINATIONS.every((d) => availability(d) !== null);

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/publications/media", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { id?: string; kind?: "image" | "video"; error?: { message?: string } } | null;
      if (!res.ok || !data?.id || !data.kind) {
        setError(data?.error?.message ?? "No se pudo subir el archivo");
        return;
      }
      setMedia({ id: data.id, kind: data.kind, name: file.name, previewUrl: URL.createObjectURL(file) });
    } finally {
      setUploading(false);
    }
  }

  function toggle(d: PublicationDestination) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });
  }

  const needsMedia = [...selected].some(destinationNeedsMedia);
  const problem =
    selected.size === 0
      ? "Elige al menos un destino"
      : needsMedia && !media
        ? "Instagram y las historias necesitan una foto o un video"
        : !media && !text.trim()
          ? "Escribe un texto o agrega una foto o video"
          : null;

  async function submit() {
    if (problem) return;
    setError(null);
    setSending(true);
    try {
      const res = await fetch("/api/publications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          mediaAssetId: media?.id ?? null,
          destinations: [...selected],
          scheduledAt: schedule ? new Date(when).toISOString() : null,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? "No se pudo publicar");
        return;
      }
      setText("");
      setMedia(null);
      setSelected(new Set());
      setSchedule(false);
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } finally {
      setSending(false);
    }
  }

  async function retry(id: string) {
    await fetch(`/api/publications/${id}/retry`, { method: "POST" });
    await load();
  }
  async function remove(id: string) {
    if (!await confirmDialog("¿Quitar esta publicación del historial? Lo que ya salió en la red no se borra.")) return;
    await fetch(`/api/publications/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="space-y-4 p-4 sm:p-6 xl:grid xl:grid-cols-2 xl:items-start xl:gap-4 xl:space-y-0">
        <section className="rounded-lg border p-5">
          <h3 className="text-[15px] font-bold tracking-tight">Publica en tus redes desde el CRM</h3>
          <p className="mt-1 text-sm text-text-2">
            Escribe una vez, elige dónde y publica en el momento o prográmalo, sin salir de la plataforma donde ya
            atiendes a tus clientes.
          </p>

          {!canPublish && (
            <p className="mt-3 rounded-md bg-subtle p-3 text-sm text-text-2">
              Solo el propietario o un administrador puede publicar. Aquí puedes ver el historial.
            </p>
          )}

          {canPublish && (
            <div className="mt-4 space-y-4">
              <div className="grid gap-2 sm:grid-cols-2">
                {PUBLICATION_DESTINATIONS.map((d) => {
                  const off = connections ? availability(d) : "Cargando…";
                  const on = selected.has(d);
                  const Icon = destinationPlatform(d) === "facebook" ? Facebook : Instagram;
                  return (
                    <button
                      key={d}
                      type="button"
                      disabled={off !== null}
                      aria-pressed={on}
                      onClick={() => toggle(d)}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border p-3 text-left transition-colors",
                        on ? "border-primary bg-subtle" : "hover:border-border-strong",
                        off !== null && "cursor-not-allowed opacity-50"
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-subtle text-text-2">
                        <Icon className="h-4 w-4" strokeWidth={1.8} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{DESTINATION_LABEL[d]}</span>
                        <span className="block truncate text-xs text-text-3">{off ?? DESTINATION_DETAIL[d]}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div>
                <Textarea
                  rows={4}
                  value={text}
                  maxLength={PUBLICATION_TEXT_MAX}
                  disabled={noChannel}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Escribe el texto de tu publicación…"
                  aria-label="Texto de la publicación"
                />
                <p className="mt-1 text-right text-xs text-text-3">
                  {text.length}/{PUBLICATION_TEXT_MAX}
                </p>
              </div>

              {noChannel && (
                <p className="text-sm text-text-2">
                  Conecta Facebook o Instagram en Ajustes → Canales para empezar a publicar.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  accept={[...PUBLICATION_IMAGE_MIMES, ...PUBLICATION_VIDEO_MIMES].join(",")}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                  }}
                />
                <Button type="button" variant="outline" size="sm" disabled={uploading || noChannel} onClick={() => fileRef.current?.click()}>
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                  {media ? "Cambiar foto o video" : "Agregar foto o video"}
                </Button>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={schedule} disabled={noChannel} onChange={(e) => setSchedule(e.target.checked)} />
                  <CalendarClock className="h-4 w-4 text-text-3" />
                  Programar
                </label>
                {schedule && (
                  <input
                    type="datetime-local"
                    value={when}
                    onChange={(e) => setWhen(e.target.value)}
                    className="h-8 rounded-md border bg-background px-2 text-sm"
                    aria-label="Fecha y hora de publicación"
                  />
                )}
                <Button type="button" size="sm" className="ml-auto" disabled={sending || uploading || noChannel || problem !== null} onClick={() => void submit()}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : schedule ? <CalendarClock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                  {schedule ? "Programar" : "Publicar"}
                </Button>
              </div>

              {media && (
                <div className="relative inline-block rounded-lg border p-1">
                  {media.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={media.previewUrl} alt={media.name} className="max-h-48 rounded-md" />
                  ) : (
                    <video src={media.previewUrl} controls className="max-h-48 rounded-md" />
                  )}
                  <button
                    type="button"
                    aria-label="Quitar archivo"
                    onClick={() => setMedia(null)}
                    className="absolute -right-2 -top-2 rounded-full border bg-background p-1"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {(error ?? (selected.size > 0 ? problem : null)) && (
                <p role="alert" className="text-sm text-danger-text">
                  {error ?? problem}
                </p>
              )}
            </div>
          )}
        </section>

        <section className="rounded-lg border p-5">
          <h3 className="text-[15px] font-bold tracking-tight">Historial</h3>
          {!loaded ? (
            <p className="mt-3 text-sm text-text-3">Cargando…</p>
          ) : items.length === 0 ? (
            <p className="mt-3 text-sm text-text-3">Todavía no hay publicaciones.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {items.map((p) => (
                <li key={p.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={STATUS_VARIANT[p.status]}>{PUBLICATION_STATUS_LABEL[p.status]}</Badge>
                    <span className="text-xs text-text-3">
                      {p.status === "scheduled" ? `Sale ${fmt(p.scheduledAt)}` : fmt(p.publishedAt ?? p.createdAt)}
                      {p.mediaKind !== "none" && ` · ${p.mediaKind === "video" ? "Video" : "Foto"}`}
                    </span>
                    {canPublish && (
                      <span className="ml-auto flex gap-1">
                        {(p.status === "failed" || p.status === "partial") && (
                          <Button type="button" size="sm" variant="outline" onClick={() => void retry(p.id)}>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reintentar
                          </Button>
                        )}
                        {p.status !== "publishing" && (
                          <Button type="button" size="sm" variant="ghost" aria-label="Quitar" onClick={() => void remove(p.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </span>
                    )}
                  </div>
                  {p.text && <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm">{p.text}</p>}
                  <ul className="mt-2 space-y-1">
                    {p.targets.map((t) => (
                      <li key={t.destination} className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant={TARGET_VARIANT[t.status]}>{TARGET_STATUS_LABEL[t.status]}</Badge>
                        <span className="text-text-2">{DESTINATION_LABEL[t.destination]}</span>
                        {t.permalink && t.status === "published" && (
                          <a href={t.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                            Ver <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {t.error && <span className="text-danger-text">{t.error}</span>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
