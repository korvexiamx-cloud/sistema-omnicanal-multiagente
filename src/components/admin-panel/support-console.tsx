"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ContactAvatar } from "@/components/avatar";
import { cn } from "@/lib/utils";
import { SUPPORT_STICKERS, type SupportMessageDto, type SupportThreadDto } from "@/lib/support-chat";

/**
 * Consola del chat de Soporte para el operador: hilos a la izquierda, conversación a la derecha. Habla con las rutas
 * `/api/admin/support/*` con la sesión del súper-admin (mismo origen): no hay llave de servicio ni proxy aparte.
 * Se actualiza sola cada 8 s; abrir un hilo lo marca como leído.
 */

const when = (iso: string) => {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString("es-MX", { day: "numeric", month: "short" })} · ${hm}`;
};

const MAX_FILES = 4;

export default function SupportConsole() {
  const [threads, setThreads] = useState<SupportThreadDto[] | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessageDto[]>([]);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stickers, setStickers] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const orgRef = useRef<string | null>(null);
  orgRef.current = orgId;

  const refresh = useCallback(async () => {
    try {
      const open = orgRef.current;
      const [t, m] = await Promise.all([
        fetch("/api/admin/support", { cache: "no-store" }),
        open ? fetch(`/api/admin/support/${encodeURIComponent(open)}`, { cache: "no-store" }) : Promise.resolve(null),
      ]);
      if (!t.ok) throw new Error("threads");
      setThreads(((await t.json()) as { threads: SupportThreadDto[] }).threads);
      if (m?.ok) setMessages(((await m.json()) as { messages: SupportMessageDto[] }).messages);
      setError(null);
    } catch {
      setError("Sin conexión: se reintenta solo.");
      setThreads((x) => x ?? []);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    setMessages([]);
    setFiles([]);
    setStickers(false);
    void refresh();
  }, [orgId, refresh]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, orgId]);

  async function send(sticker?: string) {
    if (!orgId || sending) return;
    if (!sticker && !text.trim() && files.length === 0) return;
    setSending(true);
    const form = new FormData();
    if (sticker) form.set("sticker", sticker);
    else {
      form.set("text", text);
      for (const f of files) form.append("files", f);
    }
    const res = await fetch(`/api/admin/support/${encodeURIComponent(orgId)}`, { method: "POST", body: form }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
    setSending(false);
    if (!res?.ok) return setError(body?.error?.message ?? "No se pudo enviar");
    if (!sticker) {
      setText("");
      setFiles([]);
    }
    setStickers(false);
    setError(null);
    await refresh();
  }

  const current = threads?.find((t) => t.organizationId === orgId) ?? null;
  const logo = (id: string) => `/api/admin/support/${id}/logo`;

  return (
    <div className="grid min-h-[60vh] gap-4 lg:grid-cols-[320px_1fr]">
      <nav aria-label="Conversaciones con clientes" className="max-h-[70vh] overflow-y-auto rounded-lg border border-border-strong bg-card">
        {threads === null ? (
          <p className="p-4 text-sm text-text-2">Cargando…</p>
        ) : threads.length === 0 ? (
          <p className="p-4 text-sm text-text-2">Todavía ningún cliente te ha escrito.</p>
        ) : (
          threads.map((t) => (
            <button
              key={t.organizationId}
              type="button"
              aria-current={t.organizationId === orgId ? "true" : undefined}
              onClick={() => setOrgId(t.organizationId)}
              className={cn("flex w-full items-start gap-3 border-b p-3 text-left hover:bg-subtle", t.organizationId === orgId && "bg-subtle")}
            >
              <ContactAvatar name={t.organizationName} seed={t.organizationId} photoUrl={logo(t.organizationId)} size="md" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <b className="truncate text-sm">{t.organizationName}</b>
                  {t.unreadForStaff > 0 && <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-brand-fg" aria-label={`${t.unreadForStaff} sin leer`}>{t.unreadForStaff}</span>}
                </span>
                <span className="block truncate text-xs text-text-2">{t.lastSender === "staff" ? "Tú: " : ""}{t.lastMessageText}</span>
                <span className="block text-xs text-text-3">{when(t.lastMessageAt)}</span>
              </span>
            </button>
          ))
        )}
      </nav>

      <section aria-label="Conversación" className="flex min-h-[60vh] flex-col rounded-lg border border-border-strong bg-card">
        {!orgId ? (
          <p className="p-4 text-sm text-text-2">Elige un cliente de la lista para ver su conversación.</p>
        ) : (
          <>
            <header className="flex items-center gap-3 border-b p-3">
              <ContactAvatar name={current?.organizationName ?? "Cliente"} seed={orgId} photoUrl={logo(orgId)} size="sm" />
              <h2 className="text-sm font-semibold">{current?.organizationName ?? "Cliente"}</h2>
            </header>
            <div role="log" aria-live="polite" aria-label="Mensajes" className="flex-1 space-y-3 overflow-y-auto p-3">
              {messages.map((m) => {
                const mine = m.sender === "staff";
                return (
                  <div key={m.id} className={cn("flex", mine && "justify-end")}>
                    <div className={cn("max-w-[80%] space-y-1 rounded-lg px-3 py-2 text-sm", mine ? "bg-brand text-brand-fg" : "bg-subtle")}>
                      <div className="text-xs font-semibold opacity-80">{m.senderName}</div>
                      {m.sticker && <div className="text-4xl">{m.sticker}</div>}
                      {m.attachments.map((a) =>
                        a.kind === "image" ? (
                          <a key={a.id} href={a.url} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img className="max-h-56 rounded-md" src={a.url} alt={a.name} />
                          </a>
                        ) : a.kind === "video" ? (
                          <video key={a.id} className="max-h-56 rounded-md" src={a.url} controls />
                        ) : (
                          <a key={a.id} className="block underline" href={a.url} download={a.name}>{a.name} · {(a.size / 1024).toFixed(0)} KB</a>
                        )
                      )}
                      {m.text && <div className="whitespace-pre-wrap break-words">{m.text}</div>}
                      <div className="text-right text-[11px] opacity-70">{when(m.createdAt)}{mine ? (m.seen ? " · visto" : " · enviado") : ""}</div>
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
            {files.length > 0 && (
              <div className="flex flex-wrap gap-2 border-t p-2">
                {files.map((f, k) => (
                  <span key={k} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
                    {f.name}
                    <button type="button" aria-label={`Quitar ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== k))}>✕</button>
                  </span>
                ))}
              </div>
            )}
            {stickers && (
              <div className="flex flex-wrap gap-1 border-t p-2">
                {SUPPORT_STICKERS.map((e) => (
                  <button key={e} type="button" disabled={sending} className="rounded-md p-1 text-2xl hover:bg-subtle" aria-label={`Enviar sticker ${e}`} onClick={() => void send(e)}>{e}</button>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2 border-t p-3">
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                accept="image/*,video/mp4,video/webm,video/quicktime,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.pptx"
                onChange={(e) => {
                  setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, MAX_FILES));
                  e.target.value = "";
                }}
              />
              <Button type="button" variant="outline" size="icon" aria-label="Adjuntar archivo" onClick={() => fileRef.current?.click()}>📎</Button>
              <Button type="button" variant="outline" size="icon" aria-label="Stickers" onClick={() => setStickers((v) => !v)}>🎉</Button>
              <Textarea
                value={text}
                rows={2}
                maxLength={2000}
                placeholder="Escribe tu respuesta…"
                aria-label="Tu respuesta"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <Button type="button" disabled={sending || (!text.trim() && files.length === 0)} onClick={() => void send()}>{sending ? "Enviando…" : "Enviar"}</Button>
            </div>
          </>
        )}
        {error && <p role="alert" className="p-3 text-sm font-medium text-danger-text">{error}</p>}
      </section>
    </div>
  );
}
