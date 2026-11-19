"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CheckCheck, FileText, PartyPopper, Paperclip, Send, Smile, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOperator } from "@/components/operator-provider";
import { useEvents } from "@/components/use-events";
import { SUPPORT_MAX_FILES, SUPPORT_STICKERS, SUPPORT_TEXT_MAX, type SupportMessageDto } from "@/lib/support-chat";
import { NAV_REFRESH_EVENT } from "@/lib/nav-counters";
import { cn } from "@/lib/utils";

const EMOJIS = [
  "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🙂", "😉", "😊", "😍", "🥰", "😘", "😎", "🤗", "🤔",
  "😐", "😬", "🙄", "😴", "😢", "😭", "😡", "🥳", "🤩", "😇", "🤝", "👍", "👎", "👏", "🙌", "🙏",
  "💪", "👌", "✌️", "👋", "❤️", "🧡", "💛", "💚", "💙", "💜", "🔥", "✨", "🎉", "💯", "✅", "❌",
  "⚠️", "⏳", "📌", "📎", "📷", "📞", "💬", "💡", "🛠️", "🚀", "☕", "🎁", "📅", "💳", "🔒",
];

function timeLabel(iso: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }) +
        " · " +
        d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
}

/**
 * «Soporte»: el chat entre la gente del negocio y el equipo del operador. Lo que escribe el operador llega al instante
 * por SSE; abrir esta pantalla marca esas respuestas como vistas (el contador del menú baja).
 */
export function SupportChat() {
  // Cómo se presental operador en este chat: siempre así, aunque el mensaje viejo se haya guardado con otro nombre.
  const { name: operatorName, shortName: operatorShort, supportLabel: SUPPORT_LABEL } = useOperator();
  const [messages, setMessages] = useState<SupportMessageDto[] | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [panel, setPanel] = useState<"emoji" | "sticker" | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/support").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { messages: SupportMessageDto[] };
    setMessages(data.messages);
    // El GET ya marcó lo del operador como visto: el contador del menú se relee.
    window.dispatchEvent(new Event(NAV_REFRESH_EVENT));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEvents({ onSupportMessage: () => void load(), onReconnect: () => void load() });

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function insertEmoji(e: string) {
    const el = textRef.current;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    setText((t) => (t.slice(0, at) + e + t.slice(end)).slice(0, SUPPORT_TEXT_MAX));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + e.length, at + e.length);
    });
  }

  /** Texto + archivos, o un sticker solo. */
  async function send(sticker?: string) {
    const value = text.trim();
    if (sending || (!sticker && !value && files.length === 0)) return;
    setSending(true);
    setError(null);
    const form = new FormData();
    if (sticker) form.set("sticker", sticker);
    else {
      form.set("text", value);
      for (const f of files) form.append("files", f);
    }
    const res = await fetch("/api/support", { method: "POST", body: form }).catch(() => null);
    setSending(false);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(body?.error?.message ?? "No se pudo enviar. Intenta de nuevo.");
      return;
    }
    setPanel(null);
    if (!sticker) {
      setText("");
      setFiles([]);
    }
    await load();
  }

  return (
    <div className="flex h-full w-full flex-col p-4 sm:p-6">
      <header className="mb-3">
        <h1 className="text-lg font-semibold">Soporte</h1>
        <p className="text-sm text-text-3">
          Escríbenos cualquier duda o problema con tu CRM. Te respondemos aquí mismo; toda tu gente ve esta conversación.
        </p>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto rounded-lg border bg-subtle p-3">
        {messages === null ? (
          <p className="p-6 text-center text-xs text-text-3">Cargando…</p>
        ) : messages.length === 0 ? (
          <p className="p-6 text-center text-sm text-text-3">
            Todavía no hay mensajes. Cuéntanos en qué te ayudamos y te respondemos por aquí.
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.sender === "client";
            return (
              <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[80%] rounded-lg px-3 py-2 text-sm shadow-sm",
                    mine ? "bg-brand text-brand-fg" : "border bg-background"
                  )}
                >
                  <p className={cn("mb-0.5 text-xs font-semibold", mine ? "opacity-80" : "text-brand-text")}>
                    {mine ? m.senderName : SUPPORT_LABEL}
                  </p>
                  {m.sticker && <p className="text-5xl leading-none">{m.sticker}</p>}
                  {m.attachments.map((a) =>
                    a.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={a.id} src={a.url} alt={a.name} className="mb-1 max-h-56 rounded-md" />
                    ) : a.kind === "video" ? (
                      <video key={a.id} src={a.url} controls className="mb-1 max-h-56 rounded-md" />
                    ) : (
                      <a key={a.id} href={a.url} download={a.name} className="mb-1 flex items-center gap-1.5 underline">
                        <FileText className="h-4 w-4" /> {a.name}
                      </a>
                    )
                  )}
                  {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                  <p className={cn("mt-1 flex items-center justify-end gap-1 text-xs", mine ? "opacity-80" : "text-text-3")}>
                    {timeLabel(m.createdAt)}
                    {mine &&
                      (m.seen ? (
                        <CheckCheck className="h-3 w-3" aria-label={`Visto por ${operatorShort}`} />
                      ) : (
                        <Check className="h-3 w-3" aria-label="Enviado" />
                      ))}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {files.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <span key={i} className="flex items-center gap-1 rounded-md border bg-subtle px-2 py-1 text-xs">
              {f.name}
              <button type="button" aria-label="Quitar archivo" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {panel && (
        <div className="mt-2 grid max-h-44 grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-1 overflow-y-auto rounded-md border bg-subtle p-2">
          {(panel === "sticker" ? SUPPORT_STICKERS : EMOJIS).map((e, i) => (
            <button
              key={`${e}${i}`}
              type="button"
              disabled={sending}
              onClick={() => (panel === "sticker" ? void send(e) : insertEmoji(e))}
              className={panel === "sticker" ? "text-4xl leading-tight" : "text-2xl leading-tight"}
            >
              {e}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-end gap-2">
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, SUPPORT_MAX_FILES));
            e.target.value = "";
          }}
        />
        <Button variant="outline" aria-label="Adjuntar archivo" onClick={() => fileRef.current?.click()}>
          <Paperclip className="h-4 w-4" strokeWidth={1.8} />
        </Button>
        <Button variant="outline" aria-label="Emojis" onClick={() => setPanel(panel === "emoji" ? null : "emoji")}>
          <Smile className="h-4 w-4" strokeWidth={1.8} />
        </Button>
        <Button variant="outline" aria-label="Stickers" onClick={() => setPanel(panel === "sticker" ? null : "sticker")}>
          <PartyPopper className="h-4 w-4" strokeWidth={1.8} />
        </Button>
        <textarea
          ref={textRef}
          value={text}
          rows={2}
          maxLength={SUPPORT_TEXT_MAX}
          placeholder={`Escribe tu mensaje a Soporte ${operatorName}…`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          className="max-h-40 min-h-[44px] w-full resize-none rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
        />
        <Button onClick={() => void send()} disabled={sending || (!text.trim() && files.length === 0)}>
          <Send className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
          Enviar
        </Button>
      </div>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}
