"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, FileSearch, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCan } from "@/components/permissions-provider";
import type { Entities, Insight } from "@/lib/doc-insight";

const ENTITY_LABELS: [keyof Entities, string][] = [
  ["amounts", "Montos"],
  ["dates", "Fechas"],
  ["folios", "Folios / referencias"],
  ["banks", "Bancos"],
  ["statuses", "Estatus"],
  ["names", "Nombres"],
  ["clabe", "CLABE"],
  ["rfc", "RFC"],
  ["curp", "CURP"],
  ["emails", "Correos"],
  ["phones", "Teléfonos"],
  ["addresses", "Direcciones"],
  ["urls", "Enlaces"],
];

type Props = { mode: "documentos" | "imagenes" };

type AnalyzeResult = { insight: Insight; forAgent: string };

const DOC_ACCEPT = ".pdf,.csv,.tsv,.txt,.xlsx,.docx,application/pdf,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MEDIA_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/tiff,image/bmp,image/avif,image/heic,image/heif,.heic,.heif,video/mp4,video/quicktime,video/webm,video/3gpp,.mp4,.mov,.webm,.3gp";

/** Texto propio de cada pestaña: qué lee, qué saca y qué NO hace (el interruptor es el mismo en las dos). */
const COPY = {
  documentos: {
    title: "Lectura de documentos",
    subtitle: "PDF, CSV, TXT, Excel y Word que manda el cliente: el sistema los lee solo y le pasa al agente lo importante.",
    intro:
      "Cuando un cliente manda un documento (un comprobante de pago, una factura, una cotización, una lista de precios, una identificación, una tabla…), el sistema lo abre con código, sin IA, detecta qué es y le entrega al agente los datos clave para que conteste con contexto.",
    reads: [
      "PDF de hasta 30 páginas; si es escaneado, lee las primeras 3 con OCR.",
      "CSV, TXT y TSV (detecta el formato y la codificación).",
      "Excel (.xlsx) y Word (.docx), hasta 25 MB.",
    ],
    extracts: [
      "Qué es: comprobante, factura, cotización, identificación, contrato, receta, tabla…",
      "Montos con moneda, fechas, folios, claves de rastreo, CLABE, RFC, CURP, bancos y estatus.",
      "En tablas: columnas, tipos y sumas; en listas de precios, artículo y precio.",
    ],
    limits: [
      "Un comprobante NO prueba el pago: el agente confirma el monto con lo acordado.",
      "No abre Office antiguo (.doc, .xls, .ppt), ZIP ni PDF con contraseña: pide reenviarlo como PDF.",
      "Las fotos y videos se ven en la pestaña Imágenes y videos.",
    ],
    test: "Sube un PDF, CSV, TXT, Excel o Word para ver qué entiende el sistema. No se guarda ni se manda a nadie.",
  },
  imagenes: {
    title: "Lectura de imágenes y videos",
    subtitle: "Fotos y videos que manda el cliente: el sistema lee el texto que traen (capturas, tickets, identificaciones) con OCR propio.",
    intro:
      "Cuando un cliente manda una foto o un video, el sistema lee el TEXTO que aparece (una captura de transferencia, un ticket, una identificación, una receta, un letrero) y se lo pasa al agente. No interpreta lo que se ve: si la foto no trae texto, el agente lo reconoce con naturalidad y le pide al cliente que cuente qué necesita.",
    reads: [
      "Fotos JPG, PNG, WebP, GIF, TIFF, BMP, AVIF y HEIC (iPhone), hasta 25 MB: lo que mandan WhatsApp, Messenger, Instagram y Telegram.",
      "Videos MP4, MOV, WebM y 3GP, hasta 60 MB: analiza hasta 8 fotogramas de los primeros 3 minutos.",
      "Corrige solo la orientación y el contraste antes de leer.",
    ],
    extracts: [
      "El texto visible, con el mismo análisis que un documento (montos, fechas, folios, tipo de comprobante).",
      "Una foto sin texto queda como «imagen sin texto legible» y el agente pregunta qué necesita el cliente.",
      "Si el video trae audio, lo avisa para que el agente lo pida por escrito.",
    ],
    limits: [
      "No describe lo que se ve (personas, productos, lugares) ni reconoce rostros.",
      "No transcribe el audio de videos ni de notas de voz.",
      "Texto muy borroso, escrito a mano o muy pequeño puede salir con errores: se marca con su confianza.",
    ],
    test: "Sube una foto o un video para ver qué entiende el sistema. No se guarda ni se manda a nadie.",
  },
} as const;

/**
 * Lectura de archivos (Agente de IA → Documentos / Imágenes y videos): el SISTEMA lee los PDF, CSV, Excel, Word, fotos y
 * videos que manda el cliente —con código, sin modelo de IA— y le pasa al agente lo que entendió. Un solo interruptor
 * por negocio (el mismo en las dos pestañas) y una prueba para ver qué entiende de un archivo. Un solo recuadro, a todo
 * el ancho y contraído al abrir.
 */
export function DocUnderstandingPanel({ mode }: Props) {
  const canEdit = useCan("agent_catalog");
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const media = mode === "imagenes";
  const c = COPY[mode];

  useEffect(() => {
    void fetch("/api/settings/doc-understanding")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { enabled: boolean } | null) => setEnabled(j?.enabled ?? true))
      .catch(() => setEnabled(true));
  }, []);

  const toggle = useCallback(async (next: boolean) => {
    setEnabled(next);
    const res = await fetch("/api/settings/doc-understanding", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: next }),
    }).catch(() => null);
    if (!res?.ok) {
      setEnabled(!next);
      setError("No se pudo guardar el cambio.");
    } else setError(null);
  }, []);

  const test = useCallback(async (file: File) => {
    setBusy(file.name);
    setError(null);
    setResult(null);
    const res = await fetch(`/api/documents/analyze?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      body: file,
    }).catch(() => null);
    const json = res ? await res.json().catch(() => null) : null;
    if (res?.ok && json?.insight) setResult(json as AnalyzeResult);
    else if (res?.status === 413) setError(json?.error?.message ?? "El archivo es demasiado pesado.");
    else if (!res) setError("No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.");
    else setError(json?.error?.message ?? json?.message ?? "No se pudo leer el archivo.");
    setBusy(null);
  }, []);

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="w-full p-4 sm:p-6">
        <Card>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="lectura-archivos-detalle"
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-start gap-3 p-6 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold uppercase leading-snug tracking-tight">{c.title}</span>
            </span>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                enabled === false ? "bg-muted text-muted-foreground" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
              }`}
            >
              {enabled === false ? "Apagado" : "Encendido"}
            </span>
            <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <CardContent id="lectura-archivos-detalle" className="space-y-5 border-t pt-5">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={enabled ?? true}
                  disabled={enabled === null || !canEdit}
                  onChange={(e) => void toggle(e.target.checked)}
                />
                Que el sistema lea los archivos que manda el cliente (PDF, CSV, Excel, Word, fotos y videos)
              </label>
              <div className="space-y-3 border-t pt-5">
                <div>
                  <h3 className="text-sm font-semibold">Probar un archivo</h3>
                </div>
                <input
                  ref={inputRef}
                  type="file"
                  hidden
                  accept={media ? MEDIA_ACCEPT : DOC_ACCEPT}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void test(f);
                    e.target.value = "";
                  }}
                />
                <Button type="button" variant="outline" disabled={busy !== null} onClick={() => inputRef.current?.click()}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />}
                  {busy ? "Leyendo…" : "Elegir archivo"}
                </Button>
                {busy && (
                  <p role="status" className="text-xs text-muted-foreground">
                    Leyendo «{busy}». {media ? "Una foto tarda unos segundos; un video puede tardar hasta un par de minutos." : "Puede tardar unos segundos."}
                  </p>
                )}
                {error && (
                  <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    {error}
                  </p>
                )}
                {result && <InsightView insight={result.insight} forAgent={result.forAgent} />}
              </div>
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}

function money(c: number): string {
  return `$${c.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function InsightView({ insight, forAgent }: { insight: Insight; forAgent: string }) {
  const rows = ENTITY_LABELS.filter(([k]) => (insight.entities[k] ?? []).length > 0);
  const unreadable = insight.status === "ilegible";
  const empty = insight.status === "sin_texto";
  return (
    <div className="space-y-3 rounded-lg border p-4 text-sm">
      <div>
        <p className="font-semibold">{insight.kindLabel}</p>
        <p className="text-muted-foreground">
          {insight.summary}
          {insight.status === "ok" && <> · confianza {Math.round(insight.confidence * 100)}%</>}
        </p>
      </div>
      {(unreadable || empty) && (
        <p className="flex items-start gap-1.5 rounded-md bg-muted p-2 text-xs">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {unreadable
            ? "El sistema no pudo leer este archivo. En una conversación real, el agente lo reconocería y le ofrecería al cliente reenviarlo o escribir los datos."
            : "No hay texto que leer. En una conversación real, el agente le diría al cliente que lo recibió y le pediría que cuente con palabras qué necesita."}
        </p>
      )}
      {rows.length > 0 && (
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
          {rows.map(([k, label]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words">{insight.entities[k].join(", ")}</dd>
            </div>
          ))}
        </dl>
      )}
      {insight.table && (
        <div className="space-y-1">
          <p>
            <span className="text-muted-foreground">Columnas: </span>
            {insight.table.headers.join(" · ")}
          </p>
          {(insight.table.columns ?? [])
            .filter((c) => c.sum !== undefined)
            .map((c) => (
              <p key={c.name} className="text-xs text-muted-foreground">
                {c.name}: suma {c.type === "moneda" ? money(c.sum ?? 0) : c.sum}
              </p>
            ))}
        </div>
      )}
      {(insight.priceItems?.length ?? 0) > 0 && (
        <p>
          <span className="text-muted-foreground">Artículos y precios: </span>
          {insight.priceItems.slice(0, 8).map((p) => `${p.name} ${p.price}`).join("; ")}
        </p>
      )}
      {insight.notes.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {insight.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {insight.text && (
        <details>
          <summary className="cursor-pointer text-xs font-medium">Texto leído</summary>
          <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-xs">{insight.text}</pre>
        </details>
      )}
      <details>
        <summary className="cursor-pointer text-xs font-medium">Lo que recibiría el agente</summary>
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-xs">{forAgent}</pre>
      </details>
    </div>
  );
}
