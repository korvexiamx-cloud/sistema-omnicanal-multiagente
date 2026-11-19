"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Trash2 } from "lucide-react";
import { formatClock, MAX_RECORDING_SECONDS, pickRecorderMime, voiceFileName } from "@/lib/voice-recorder";

/**
 * Barra de grabación de la Bandeja: empieza a grabar al montarse (el clic en el micrófono ya fue el permiso del
 * usuario), muestra el reloj y entrega el archivo al enviar. Nada se sube hasta que se pulsa enviar; descartar suelta
 * el micrófono y tira la grabación.
 */
export function VoiceRecorder({
  busy,
  onCancel,
  onRecorded,
}: {
  busy: boolean;
  onCancel: () => void;
  onRecorded: (file: File) => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const send = useRef(false);
  const discard = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const onRecordedRef = useRef(onRecorded);
  onRecordedRef.current = onRecorded;

  function release() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }

  useEffect(() => {
    let alive = true;
    async function start() {
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setError("Este navegador no puede grabar audio. Adjunta un archivo de audio con el clip.");
        return;
      }
      const mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m));
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.current = s;
        const rec = mime ? new MediaRecorder(s, { mimeType: mime }) : new MediaRecorder(s);
        recorder.current = rec;
        rec.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.current.push(e.data);
        };
        rec.onstop = () => {
          release();
          if (discard.current || !send.current) return;
          const type = rec.mimeType || mime || "audio/webm";
          const blob = new Blob(chunks.current, { type });
          if (blob.size === 0) {
            setError("No se grabó nada. Revisa el micrófono.");
            return;
          }
          onRecordedRef.current(new File([blob], voiceFileName(type), { type }));
        };
        rec.start(1000);
        timer.current = setInterval(() => setSeconds((n) => n + 1), 1000);
      } catch {
        setError("No se pudo usar el micrófono. Permite el acceso en el navegador e inténtalo de nuevo.");
      }
    }
    void start();
    return () => {
      alive = false;
      discard.current = true;
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      release();
    };
  }, []);

  function stopAndSend() {
    send.current = true;
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  // Al llegar al tope se envía sola, en vez de seguir grabando sin que se note.
  useEffect(() => {
    if (seconds >= MAX_RECORDING_SECONDS) stopAndSend();
  }, [seconds]);

  return (
    <div className="flex items-center gap-3 rounded-[23px] border border-border-strong bg-background py-1.5 pl-3 pr-1.5 shadow-sm">
      <button
        type="button"
        onClick={() => {
          discard.current = true;
          if (recorder.current?.state === "recording") recorder.current.stop();
          release();
          onCancel();
        }}
        disabled={busy}
        aria-label="Descartar la grabación"
        title="Descartar"
        className="rounded p-1.5 text-text-3 hover:bg-secondary hover:text-destructive"
      >
        <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
      </button>
      {error ? (
        <p role="alert" className="min-w-0 flex-1 text-sm text-destructive">
          {error}
        </p>
      ) : (
        <p className="flex min-w-0 flex-1 items-center gap-2 text-sm" role="status">
          <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-red-500" aria-hidden />
          <span className="font-mono tabular-nums">{formatClock(seconds)}</span>
          <span className="truncate text-text-3">{busy ? "Enviando…" : "Grabando nota de voz…"}</span>
        </p>
      )}
      <button
        type="button"
        onClick={stopAndSend}
        disabled={busy || !!error}
        aria-label="Enviar la nota de voz"
        className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg transition-[opacity,background-color] hover:bg-brand-hover disabled:opacity-40"
      >
        <Send className="h-4 w-4" strokeWidth={1.7} />
      </button>
    </div>
  );
}
