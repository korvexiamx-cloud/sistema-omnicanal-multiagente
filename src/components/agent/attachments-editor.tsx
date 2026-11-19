"use client";

import { useEffect, useRef, useState } from "react";
import { FileAudio, FileText, Image as ImageIcon, Link2, MapPin, Package, Plus, UserRound, Video, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_ATTACHMENTS,
  attachmentKindLabel,
  fileKindOf,
  type Attachment,
} from "@/lib/message-attachments";

/**
 * Adjuntos de un mensaje fijo o de una respuesta del Conocimiento: archivos (imagen, video, audio, PDF), enlaces,
 * productos o servicios del Catálogo, perfiles del equipo y lugares. Lo que se elige sale junto con el texto cuando el
 * agente usa esa entrada. Los nombres de productos, personas y lugares se leen de sus pantallas; si alguno ya no
 * existe, se muestra como «ya no existe» (y el envío lo omite).
 */

type Options = {
  catalog: { id: string; name: string }[];
  profiles: { id: string; name: string }[];
  locations: { id: string; name: string }[];
};

let optionsCache: Promise<Options> | null = null;
function loadOptions(force = false): Promise<Options> {
  if (!optionsCache || force) {
    optionsCache = (async () => {
      const [c, p, l] = await Promise.all([
        fetch("/api/catalog").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/team/profiles").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/calendar/locations").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      return {
        catalog: ((c?.items ?? []) as { id: string; name: string }[]).map((i) => ({ id: i.id, name: i.name })),
        profiles: (
          (p?.profiles ?? []) as { userId: string; name: string; publicName: string | null; showToClients: boolean }[]
        )
          .filter((x) => x.showToClients)
          .map((x) => ({ id: x.userId, name: x.publicName || x.name })),
        locations: ((l?.locations ?? []) as { id: string; name: string; active?: boolean }[])
          .filter((x) => x.active !== false)
          .map((x) => ({ id: x.id, name: x.name })),
      };
    })();
  }
  return optionsCache;
}

function iconFor(a: Attachment) {
  if (a.type === "file") {
    const k = fileKindOf(a.mime);
    return k === "image" ? ImageIcon : k === "video" ? Video : k === "audio" ? FileAudio : FileText;
  }
  return a.type === "link" ? Link2 : a.type === "catalog" ? Package : a.type === "profile" ? UserRound : MapPin;
}

type Mode = null | "link" | "catalog" | "profile" | "location";

export function AttachmentsEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: Attachment[];
  onChange: (next: Attachment[]) => void;
  disabled?: boolean;
}) {
  const [options, setOptions] = useState<Options | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    if (value.some((a) => a.type === "catalog" || a.type === "profile" || a.type === "location") || mode) {
      void loadOptions().then((o) => alive && setOptions(o));
    }
    return () => {
      alive = false;
    };
  }, [mode, value]);

  const full = value.length >= MAX_ATTACHMENTS;
  const add = (a: Attachment) => {
    onChange([...value, a]);
    setMode(null);
    setUrl("");
    setLabel("");
    setErr(null);
  };

  function nameOf(a: Attachment): string {
    if (a.type === "file") return a.name;
    if (a.type === "link") return a.label?.trim() || a.url;
    const list = a.type === "catalog" ? options?.catalog : a.type === "profile" ? options?.profiles : options?.locations;
    if (!list) return "…";
    return list.find((x) => x.id === a.id)?.name ?? "ya no existe";
  }

  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/agent/attachments?name=${encodeURIComponent(file.name)}`, {
        method: "POST",
        body: file,
      });
      const d = (await res.json().catch(() => null)) as { attachment?: Attachment; error?: { message?: string } } | null;
      if (!res.ok || !d?.attachment) return setErr(d?.error?.message ?? "No se pudo subir el archivo");
      add(d.attachment);
    } catch {
      setErr("No se pudo subir el archivo. Revisa tu conexión.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const picker = (kind: "catalog" | "profile" | "location", items: { id: string; name: string }[] | undefined) => (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Elegir"
        className="h-9 min-w-[14rem] rounded-md border border-border-strong bg-background px-2 text-sm"
        defaultValue=""
        onChange={(e) => e.target.value && add({ type: kind, id: e.target.value })}
      >
        <option value="">
          {!items
            ? "Cargando…"
            : items.length === 0
              ? kind === "profile"
                ? "Nadie se muestra a clientes todavía"
                : "No hay opciones"
              : "Elige…"}
        </option>
        {(items ?? []).map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
      <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>
        Cancelar
      </Button>
    </div>
  );

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-text-2">Adjuntos (opcional)</p>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((a, i) => {
            const Icon = iconFor(a);
            return (
              <li key={`${a.type}-${i}`} className="flex max-w-full items-center gap-1.5 rounded-full border bg-subtle py-1 pl-2.5 pr-1 text-xs">
                <Icon className="h-3.5 w-3.5 shrink-0 text-text-3" />
                <span className="truncate">
                  <span className="text-text-3">{attachmentKindLabel(a)} · </span>
                  {nameOf(a)}
                </span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label="Quitar adjunto"
                    className="rounded-full p-0.5 text-text-3 hover:text-destructive"
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!disabled && mode === null && (
        <div className="flex flex-wrap gap-1.5">
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept="image/png,image/jpeg,image/webp,video/mp4,video/3gpp,audio/ogg,audio/mpeg,audio/mp4,audio/aac,audio/amr,application/pdf"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          <Button type="button" size="sm" variant="outline" disabled={full || busy} onClick={() => fileRef.current?.click()}>
            <Plus className="h-3.5 w-3.5" /> {busy ? "Subiendo…" : "Imagen, video, audio o PDF"}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => setMode("link")}>
            <Link2 className="h-3.5 w-3.5" /> Enlace
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => setMode("catalog")}>
            <Package className="h-3.5 w-3.5" /> Producto o servicio
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => setMode("profile")}>
            <UserRound className="h-3.5 w-3.5" /> Perfil
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => setMode("location")}>
            <MapPin className="h-3.5 w-3.5" /> Ubicación
          </Button>
        </div>
      )}

      {mode === "link" && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Enlace"
            className="h-9 min-w-[16rem] flex-1"
            placeholder="https://…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Input
            aria-label="Nombre del enlace"
            className="h-9 w-44"
            placeholder="Nombre (opcional)"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            disabled={!/^https?:\/\/\S+$/i.test(url.trim())}
            onClick={() => add({ type: "link", url: url.trim(), ...(label.trim() ? { label: label.trim() } : {}) })}
          >
            Agregar
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>
            Cancelar
          </Button>
        </div>
      )}
      {mode === "catalog" && picker("catalog", options?.catalog)}
      {mode === "profile" && picker("profile", options?.profiles)}
      {mode === "location" && picker("location", options?.locations)}

      {err && <p className="text-xs text-destructive">{err}</p>}
      <p className="text-xs text-text-3">
        Salen junto con el texto cuando el agente usa este mensaje. Productos, perfiles y ubicaciones se mandan con sus
        datos reales (privacidad del perfil incluida).
      </p>
    </div>
  );
}
