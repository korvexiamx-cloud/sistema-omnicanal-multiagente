"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Film, Link as LinkIcon, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { CatalogMediaDto } from "@/server/catalog/media-dto";

const MAX_FILES = 12;

type UploadState = { key: string; name: string; pct: number; error?: string };

/** XHR (no `fetch`): es lo único que reporta progreso de subida, necesario para videos pesados. */
function uploadRaw(url: string, file: File, onProgress: (pct: number) => void): Promise<string | null> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(null);
      let msg: string | null = null;
      try {
        msg = JSON.parse(xhr.responseText)?.error?.message ?? null;
      } catch {
        // respuesta sin JSON
      }
      resolve(msg ?? `No se pudo subir el archivo (${xhr.status})`);
    };
    xhr.onerror = () => resolve("No se pudo subir el archivo: revisa tu conexión e intenta de nuevo.");
    xhr.ontimeout = () => resolve("La subida tardó demasiado: revisa tu conexión e intenta de nuevo.");
    xhr.timeout = 5 * 60 * 1000;
    xhr.send(file);
  });
}

/**
 * Multimedia de un artículo: varias imágenes y videos, por subida o enlace,
 * con arrastrar y soltar, miniaturas, borrar y reordenar. El PRIMERO es el
 * principal: lleva la ficha del artículo cuando el agente lo manda por el canal.
 * Se llena DESPUÉS de crear el artículo.
 */
export function CatalogMediaSection({
  itemId,
  onChanged,
  leading,
}: {
  itemId: string;
  onChanged: () => void;
  /** Miniatura de la foto del artículo (o su recuadro vacío): va al lado de los archivos. */
  leading?: React.ReactNode;
}) {
  const [media, setMedia] = useState<CatalogMediaDto[] | null>(null);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [link, setLink] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const base = `/api/catalog/${itemId}/media`;

  const load = useCallback(async () => {
    const res = await fetch(base).catch(() => null);
    if (res?.ok) setMedia(((await res.json()) as { media: CatalogMediaDto[] }).media);
    else setMedia((m) => m ?? []);
  }, [base]);
  useEffect(() => {
    void load();
  }, [load]);

  const full = (media?.length ?? 0) + uploads.filter((u) => !u.error).length >= MAX_FILES;

  async function handleFiles(files: File[]) {
    setError(null);
    for (const file of files) {
      if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
        setError(`«${file.name}» no es una imagen ni un video.`);
        continue;
      }
      const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 6)}`;
      setUploads((u) => [...u, { key, name: file.name, pct: 0 }]);
      const err = await uploadRaw(base, file, (pct) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, pct } : x))));
      if (err) setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: err } : x)));
      else setUploads((u) => u.filter((x) => x.key !== key));
      await load();
      onChanged();
    }
  }

  async function addLink() {
    if (!link.trim() || linkBusy) return;
    setLinkBusy(true);
    setError(null);
    const res = await fetch(`${base}/link`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: link.trim() }),
    }).catch(() => null);
    setLinkBusy(false);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return setError(d?.error?.message ?? "No se pudo agregar el enlace. Intenta de nuevo.");
    }
    setLink("");
    await load();
    onChanged();
  }

  async function remove(id: string) {
    setError(null);
    setMedia((m) => m && m.filter((x) => x.id !== id));
    const res = await fetch(`${base}/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError("No se pudo borrar. Intenta de nuevo.");
    await load();
    onChanged();
  }

  async function move(from: number, to: number) {
    if (!media || from === to || to < 0 || to >= media.length) return;
    const next = [...media];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setMedia(next);
    const res = await fetch(`${base}/order`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: next.map((x) => x.id) }),
    }).catch(() => null);
    if (!res?.ok) setError("No se pudo guardar el orden. Se recargó el actual.");
    await load();
    onChanged();
  }

  return (
    <section className="mt-3 space-y-3 border-t pt-3" aria-label="Multimedia">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold uppercase">Multimedia</p>
        <p className="text-xs text-text-3">
          Imágenes y videos que el agente puede mandar. El primero es el principal. {media?.length ?? 0}/{MAX_FILES}
        </p>
      </div>

      {((media && media.length > 0) || (leading && media !== null)) && (
        <ul className="flex flex-wrap gap-2">
          {(media ?? []).map((m, i) => (
            <li
              key={m.id}
              draggable
              onDragStart={() => setDragFrom(i)}
              onDragOver={(e) => {
                if (dragFrom !== null) e.preventDefault();
              }}
              onDrop={(e) => {
                if (dragFrom === null) return;
                e.preventDefault();
                void move(dragFrom, i);
                setDragFrom(null);
              }}
              onDragEnd={() => setDragFrom(null)}
              className={cn("group relative h-24 w-24 overflow-hidden rounded-md border bg-muted", dragFrom === i && "opacity-40")}
            >
              {m.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- archivo propio servido por la app
                <img src={m.url} alt={`Imagen ${i + 1}`} className="h-full w-full object-cover" draggable={false} />
              ) : (
                <>
                  <video src={m.url} muted preload="metadata" className="h-full w-full object-cover" aria-label={`Video ${i + 1}`} />
                  <Film className="pointer-events-none absolute left-1 top-1 h-4 w-4 text-white drop-shadow" aria-hidden />
                </>
              )}
              {i === 0 && (
                <span className="absolute bottom-0 left-0 rounded-tr bg-brand px-1.5 py-0.5 text-xs font-semibold text-brand-fg uppercase">Principal</span>
              )}
              {m.source === "link" && <LinkIcon className="absolute right-1 top-1 h-3.5 w-3.5 text-white drop-shadow" aria-label="Desde enlace" />}
              <div className="absolute inset-x-0 bottom-0 flex justify-between gap-0.5 bg-black/55 p-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100">
                <button type="button" aria-label="Mover antes" disabled={i === 0} onClick={() => void move(i, i - 1)} className="rounded p-0.5 text-white hover:bg-white/20 disabled:opacity-30">
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button type="button" aria-label="Borrar" onClick={() => void remove(m.id)} className="rounded p-0.5 text-white hover:bg-white/20">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button type="button" aria-label="Mover después" disabled={i === (media?.length ?? 0) - 1} onClick={() => void move(i, i + 1)} className="rounded p-0.5 text-white hover:bg-white/20 disabled:opacity-30">
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
          {leading && media !== null && media.length === 0 && <li className="h-24 w-24 shrink-0">{leading}</li>}
        </ul>
      )}

      {uploads.length > 0 && (
        <ul className="space-y-1.5" aria-live="polite">
          {uploads.map((u) => (
            <li key={u.key} className="text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">{u.name}</span>
                {u.error ? (
                  <button type="button" className="text-text-3 underline" onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}>
                    Quitar
                  </button>
                ) : (
                  <span className="tabular-nums text-text-3">{u.pct >= 100 ? "Procesando…" : `${u.pct}%`}</span>
                )}
              </div>
              {u.error ? (
                <p role="alert" className="text-destructive">
                  {u.error}
                </p>
              ) : (
                <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-brand transition-[width]" style={{ width: `${u.pct}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDropping(true);
          }
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDropping(false);
          void handleFiles(Array.from(e.dataTransfer.files));
        }}
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-md border border-dashed p-3 text-sm transition-colors",
          dropping ? "border-brand bg-brand-tint" : "border-border-strong"
        )}
      >
        <Upload className="h-4 w-4 text-text-3" aria-hidden />
        <span className="text-text-2">Arrastra imágenes o videos aquí, o</span>
        <input
          ref={input}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,video/*"
          className="sr-only"
          aria-label="Elegir archivos de multimedia"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void handleFiles(files);
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => input.current?.click()}>
          Elegir archivos
        </Button>
        {full && <span className="text-xs text-text-3">Llegaste al máximo de {MAX_FILES}.</span>}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor={`media-link-${itemId}`} className="text-xs text-text-3">
            O pega un enlace directo a una imagen o video (https)
          </label>
          <Input
            id={`media-link-${itemId}`}
            inputMode="url"
            placeholder="https://…/foto.jpg"
            value={link}
            disabled={linkBusy || full}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void addLink();
            }}
          />
        </div>
        <Button type="button" size="sm" variant="outline" disabled={!link.trim() || linkBusy || full} onClick={() => void addLink()}>
          {linkBusy ? "Descargando…" : "Agregar enlace"}
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
