"use client";

import { adWindowLeft } from "@/components/inbox/ad-window-badge";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  MapPin,
  MessageSquareText,
  Mic,
  Package,
  Paperclip,
  Plus,
  Share2,
  Send,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import type { ConversationDto, TemplateDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatBytes } from "./helpers";
import { TemplateSender } from "./template-sender";
import { useCan } from "@/components/permissions-provider";
import { CatalogPicker, loadSendableItems } from "./catalog-picker";
import { EmojiButton } from "./emoji-button";
import { SharePicker, loadShareOptions } from "./share-picker";
import { MacroPicker, loadMacros } from "./macro-picker";
import { VoiceRecorder } from "./voice-recorder";

/** 008 — Panel secundario del clip: formulario de ubicación o contacto. */
type AttachPanel = "location" | "contact" | null;

/** Extrae lat,long de "21.019, -101.257" o de un enlace de Google Maps. */
function parseCoords(raw: string): { latitude: number; longitude: number } | null {
  const m =
    raw.match(/(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/) ??
    raw.match(/@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
  if (!m) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

export function Composer({
  conversation,
  onSend,
  onSent,
}: {
  conversation: ConversationDto;
  onSend: (text: string) => Promise<string | null>;
  onSent: () => void;
}) {
  const [text, setText] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuView, setMenuView] = useState<"main" | "templates">("main");
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [hasCatalog, setHasCatalog] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [hasShare, setHasShare] = useState(false);
  // Respuestas (Q/A) del Conocimiento: atajos de un clic para contestar sin teclear.
  const [answers, setAnswers] = useState<{ id: string; question: string; hasMedia: boolean }[]>([]);
  const [answersOpen, setAnswersOpen] = useState(false);
  const [macroOpen, setMacroOpen] = useState(false);
  const [hasMacros, setHasMacros] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<TemplateDto[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [panel, setPanel] = useState<AttachPanel>(null);
  // Grabando una nota de voz (la barra de grabación reemplaza a la caja de texto).
  const [recording, setRecording] = useState(false);
  const [coordsRaw, setCoordsRaw] = useState("");
  const [placeName, setPlaceName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const canWrite = useCan("messages");
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /** Mete el emoji donde está el cursor (o al final) y devuelve el foco a la caja. */
  function insertEmoji(emoji: string) {
    const ta = taRef.current;
    const start = ta?.selectionStart ?? text.length;
    const end = ta?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + emoji + text.slice(end));
    requestAnimationFrame(() => {
      ta?.focus();
      ta?.setSelectionRange(start + emoji.length, start + emoji.length);
      autogrow();
    });
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/templates")
      .then((r) => (r.ok ? r.json() : { templates: [] }))
      .then((d: { templates?: TemplateDto[] }) => {
        if (!cancelled)
          setTemplates((d.templates ?? []).filter((t) => t.status === "approved"));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // El botón del catálogo solo existe si el negocio tiene el Catálogo encendido y con artículos.
  useEffect(() => {
    if (!canWrite) return;
    let alive = true;
    void loadSendableItems().then((items) => alive && setHasCatalog(!!items && items.length > 0));
    void loadShareOptions().then((o) => {
      if (!alive) return;
      setHasShare(!!o && o.locations.length + o.profiles.length + (o.answers?.length ?? 0) > 0);
      setAnswers(o?.answers ?? []);
    });
    void loadMacros().then((m) => alive && setHasMacros(m.length > 0));
    return () => {
      alive = false;
    };
  }, [canWrite]);

  // La URL del preview de imagen se libera al reemplazar/limpiar el archivo.
  useEffect(() => {
    return () => {
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, [filePreview]);

  function autogrow() {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }

  function pickFile(f: File | null) {
    if (filePreview) URL.revokeObjectURL(filePreview);
    setFile(f);
    setFilePreview(f && f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
    setPanel(null);
    setError(null);
  }

  async function apiSend(path: string, init: RequestInit): Promise<string | null> {
    const res = await fetch(path, init);
    if (res.ok) return null;
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    return data?.message ?? `Error ${res.status}`;
  }

  async function submit() {
    setError(null);

    if (file) {
      // El adjunto sí espera: sube el archivo y no tiene sentido encolar otro
      // mientras tanto.
      if (sending) return;
      setSending(true);
      const form = new FormData();
      form.set("file", file);
      const caption = text.trim();
      if (caption) form.set("caption", caption);
      const err = await apiSend(
        `/api/conversations/${conversation.id}/messages/media`,
        { method: "POST", body: form }
      );
      setSending(false);
      if (err) {
        setError(err);
        return;
      }
      pickFile(null);
      setText("");
      if (taRef.current) taRef.current.style.height = "auto";
      onSent();
      return;
    }

    const value = text.trim();
    if (!value) return;
    // Aquí NO se espera al servidor. Enviar tarda ~1.5 s (el viaje a Meta) y
    // durante ese rato el renglón siguiente se escribía encima del anterior y
    // salía todo como un solo mensaje. El campo se limpia ya; la burbuja
    // "enviando" del hilo es la que informa el estado real.
    setText("");
    if (taRef.current) taRef.current.style.height = "auto";
    const err = await onSend(value);
    if (err) {
      setError(err);
      // Lo que no salió vuelve al campo. Si ya empezaste a escribir otra cosa
      // se antepone en vez de pisarte: nada se pierde en silencio.
      setText((actual) => (actual ? `${value}\n${actual}` : value));
      taRef.current?.focus();
      setTimeout(autogrow, 0);
    }
  }

  /** Sube la nota de voz grabada: el servidor la pasa a Ogg/Opus si el navegador grabó WebM. */
  async function sendVoice(voice: File) {
    if (sending) return;
    setSending(true);
    setError(null);
    const form = new FormData();
    form.set("file", voice);
    const err = await apiSend(`/api/conversations/${conversation.id}/messages/media`, { method: "POST", body: form });
    setSending(false);
    if (err) {
      setError(err);
      setRecording(false);
      return;
    }
    setRecording(false);
    onSent();
  }

  async function submitLocation() {
    const coords = parseCoords(coordsRaw);
    if (!coords) {
      setError("Coordenadas inválidas — pega «lat, long» o un enlace de Google Maps");
      return;
    }
    setSending(true);
    setError(null);
    const err = await apiSend(`/api/conversations/${conversation.id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "location",
        location: { ...coords, ...(placeName.trim() ? { name: placeName.trim() } : {}) },
      }),
    });
    setSending(false);
    if (err) {
      setError(err);
      return;
    }
    setPanel(null);
    setCoordsRaw("");
    setPlaceName("");
    onSent();
  }

  async function submitContact() {
    if (!contactName.trim() || contactPhone.trim().length < 5) {
      setError("El contacto necesita nombre y teléfono");
      return;
    }
    setSending(true);
    setError(null);
    const err = await apiSend(`/api/conversations/${conversation.id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "contacts",
        contacts: [{ name: contactName.trim(), phone: contactPhone.trim() }],
      }),
    });
    setSending(false);
    if (err) {
      setError(err);
      return;
    }
    setPanel(null);
    setContactName("");
    setContactPhone("");
    onSent();
  }

  // Instagram y Messenger: fuera de la ventana de 24 h no se puede escribir
  // (la etiqueta HUMAN_AGENT requiere aprobación de Meta).
  if (
    (conversation.channel === "instagram" || conversation.channel === "messenger") &&
    !conversation.windowOpen
  ) {
    const canal = conversation.channel === "instagram" ? "Instagram" : "Messenger";
    return (
      <div className="border-t bg-background px-[18px] py-3.5">
        <div className="flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
          <div>
            <p className="font-medium">La ventana de 24 horas está cerrada.</p>
            <p className="opacity-80">
              {canal} solo permite responder dentro de las 24 horas siguientes
              al último mensaje del cliente. Podrás
              escribirle cuando vuelva a mandarte un mensaje.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Solo WhatsApp reabre una conversación con plantilla aprobada; Telegram no
  // tiene ventana (ver channels/capabilities).
  if (conversation.channel === "whatsapp" && !conversation.windowOpen) {
    return (
      <div className="border-t bg-background px-[18px] py-3.5">
        <div className="mb-3 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
          <div>
            <p className="font-medium">La ventana de 24 horas está cerrada.</p>
            <p className="opacity-80">
              WhatsApp solo permite texto libre dentro de las 24 horas
              siguientes al último mensaje del cliente. Para retomar la
              conversación, envía una plantilla aprobada.
              {adWindowLeft(conversation.adWindowUntil) && (
                <> Como vino de un anuncio, las plantillas que envíes son gratis (quedan {adWindowLeft(conversation.adWindowUntil)} de la ventana de 72 h).</>
              )}
            </p>
          </div>
        </div>
        <TemplateSender conversationId={conversation.id} onSent={onSent} />
      </div>
    );
  }

  const canSubmit = file !== null || text.trim().length > 0;

  // Rol de solo consulta (o sin «Escribir mensajes»): se ve la conversación, no se responde. El servidor también lo rechaza.
  if (!canWrite) {
    return (
      <div role="note" className="border-t bg-subtle px-4 py-3 text-sm text-muted-foreground">
        Tu rol no puede escribir mensajes. Puedes consultar esta conversación.
      </div>
    );
  }

  // Lo que no se usa en cada mensaje vive en el menú «+»; adjuntar y emojis quedan a la vista.
  const menuItems: { key: string; label: string; icon: typeof MapPin; run: () => void }[] = [
    { key: "location", label: "Enviar ubicación", icon: MapPin, run: () => setPanel("location") },
    { key: "contact", label: "Compartir contacto", icon: UserRound, run: () => setPanel("contact") },
  ];
  if (answers.length > 0)
    menuItems.push({ key: "answers", label: "Respuestas rápidas", icon: MessageSquareText, run: () => setAnswersOpen(true) });
  if (conversation.channel === "whatsapp" && templates.length > 0)
    menuItems.push({ key: "templates", label: "Plantillas", icon: FileText, run: () => {} });
  if (hasShare)
    menuItems.push({ key: "share", label: "Compartir un lugar o perfil", icon: Share2, run: () => setShareOpen(true) });
  if (hasCatalog)
    menuItems.push({ key: "catalog", label: "Enviar un producto", icon: Package, run: () => setCatalogOpen(true) });
  if (hasMacros) menuItems.push({ key: "macro", label: "Macros", icon: Zap, run: () => setMacroOpen(true) });

  return (
    <div className="border-t bg-background px-[18px] pb-4 pt-4">
      {file && (
        <div className="mb-2.5 flex items-center gap-2.5 rounded-md border bg-subtle p-2.5">
          {filePreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={filePreview}
              alt={file.name}
              className="h-14 w-14 rounded object-cover"
            />
          ) : (
            <FileText className="h-8 w-8 shrink-0 text-brand" strokeWidth={1.5} />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{file.name}</p>
            <p className="text-xs text-text-3">
              {formatBytes(file.size)} · el texto de abajo va como pie del adjunto
            </p>
          </div>
          <button
            onClick={() => pickFile(null)}
            aria-label="Quitar adjunto"
            className="rounded p-1 text-text-3 hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {panel === "location" && (
        <div className="mb-2.5 flex flex-wrap items-end gap-2 rounded-md border bg-subtle p-2.5">
          <label className="min-w-0 flex-1 text-xs text-text-2">
            Coordenadas o enlace de Google Maps
            <input
              value={coordsRaw}
              onChange={(e) => setCoordsRaw(e.target.value)}
              placeholder="21.019, -101.257"
              className="mt-1 w-full rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
            />
          </label>
          <label className="min-w-0 flex-1 text-xs text-text-2">
            Nombre del lugar (opcional)
            <input
              value={placeName}
              onChange={(e) => setPlaceName(e.target.value)}
              placeholder="Oficina AISHIA"
              className="mt-1 w-full rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
            />
          </label>
          <button
            onClick={() => void submitLocation()}
            disabled={sending}
            className="rounded-full bg-brand px-3.5 py-1.5 text-sm font-semibold text-brand-fg shadow-sm hover:bg-brand-hover disabled:opacity-40"
          >
            Enviar ubicación
          </button>
          <button
            onClick={() => setPanel(null)}
            aria-label="Cancelar"
            className="rounded p-1 text-text-3 hover:bg-secondary"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {panel === "contact" && (
        <div className="mb-2.5 flex flex-wrap items-end gap-2 rounded-md border bg-subtle p-2.5">
          <label className="min-w-0 flex-1 text-xs text-text-2">
            Nombre
            <input
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Xavier Pérez"
              className="mt-1 w-full rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
            />
          </label>
          <label className="min-w-0 flex-1 text-xs text-text-2">
            Teléfono
            <input
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+52 462 123 4567"
              className="mt-1 w-full rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
            />
          </label>
          <button
            onClick={() => void submitContact()}
            disabled={sending}
            className="rounded-full bg-brand px-3.5 py-1.5 text-sm font-semibold text-brand-fg shadow-sm hover:bg-brand-hover disabled:opacity-40"
          >
            Enviar contacto
          </button>
          <button
            onClick={() => setPanel(null)}
            aria-label="Cancelar"
            className="rounded p-1 text-text-3 hover:bg-secondary"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {recording && (
        <VoiceRecorder busy={sending} onCancel={() => setRecording(false)} onRecorded={(f) => void sendVoice(f)} />
      )}

      {/* La caja de escritura en píldora, como la del mockup de la landing */}
      <div
        className={cn(
          // `flex-wrap`: con el panel de detalles abierto el hilo queda angosto (1366 px) y la fila de íconos se comía TODO el
          // ancho: la caja de texto quedaba en 0 px y no se podía escribir. Ahora la caja baja a su propio renglón.
          "flex flex-wrap items-end gap-x-2 gap-y-0.5 rounded-[23px] border border-border-strong bg-background py-1.5 pl-2 pr-1.5 shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft",
          recording && "hidden"
        )}
      >
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />
        <div className="flex flex-wrap items-center gap-0.5">
          <button
            onClick={() => fileRef.current?.click()}
            aria-label="Adjuntar archivo"
            title="Adjuntar imagen, video, audio o documento"
            className="rounded p-1.5 text-text-3 transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Paperclip className="h-[18px] w-[18px]" strokeWidth={1.7} />
          </button>
          <EmojiButton onEmoji={insertEmoji} />
          {menuItems.length > 0 && (
            <div className="relative">
              <button
                onClick={() => {
                  setMenuView("main");
                  setMenuOpen((o) => !o);
                }}
                aria-label="Más opciones"
                aria-expanded={menuOpen}
                title="Ubicación, contacto, respuestas rápidas, plantillas y más"
                className={cn(
                  "rounded p-1.5 text-text-3 transition-colors hover:bg-secondary hover:text-foreground",
                  menuOpen && "bg-secondary text-brand"
                )}
              >
                <Plus className={cn("h-[18px] w-[18px] transition-transform", menuOpen && "rotate-45")} strokeWidth={1.9} />
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div
                    role="menu"
                    className="absolute bottom-full left-0 z-20 mb-2 max-h-[min(24rem,60dvh)] w-64 overflow-y-auto rounded-lg border bg-card p-1.5 shadow-xl"
                  >
                    {menuView === "templates" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setMenuView("main")}
                          className="mb-1 flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-semibold uppercase tracking-[0.08em] text-text-3 hover:bg-secondary"
                        >
                          <ChevronLeft className="h-4 w-4" strokeWidth={1.8} />
                          Plantillas
                        </button>
                        {templates.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            role="menuitem"
                            title={t.body}
                            onClick={() => {
                              const firstName = conversation.contact.name.split(" ")[0] ?? "";
                              setText(t.body.replace(/\{\{\s*1\s*\}\}/g, firstName));
                              setMenuOpen(false);
                              taRef.current?.focus();
                              setTimeout(autogrow, 0);
                            }}
                            className="block w-full truncate rounded-md px-2.5 py-2 text-left text-sm hover:bg-secondary"
                          >
                            {t.name.replace(/_/g, " ")}
                          </button>
                        ))}
                      </>
                    ) : (
                      menuItems.map((it) => (
                        <button
                          key={it.key}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            if (it.key === "templates") {
                              setMenuView("templates");
                              return;
                            }
                            setMenuOpen(false);
                            it.run();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-secondary"
                        >
                          <it.icon className="h-[18px] w-[18px] shrink-0 text-text-3" strokeWidth={1.7} />
                          <span className="min-w-0 flex-1 truncate">{it.label}</span>
                          {it.key === "templates" && <ChevronRight className="h-4 w-4 text-text-3" strokeWidth={1.8} />}
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        <textarea
          ref={taRef}
          placeholder={file ? "Pie del adjunto (opcional)…" : "Escribe una respuesta…"}
          value={text}
          rows={1}
          onChange={(e) => {
            setText(e.target.value);
            autogrow();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          className="max-h-[120px] min-w-[9rem] flex-1 resize-none self-center bg-transparent py-1 text-sm leading-relaxed outline-none placeholder:text-text-3"
        />
        {canSubmit ? (
          <button
            onClick={() => void submit()}
            disabled={sending}
            aria-label="Enviar"
            className={cn(
              "flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg transition-[opacity,background-color] hover:bg-brand-hover",
              sending && "opacity-40"
            )}
          >
            <Send className="h-4 w-4" strokeWidth={1.7} />
          </button>
        ) : (
          <button
            onClick={() => {
              setError(null);
              setRecording(true);
            }}
            disabled={sending}
            aria-label="Grabar nota de voz"
            title="Grabar y enviar una nota de voz"
            className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg transition-[opacity,background-color] hover:bg-brand-hover disabled:opacity-40"
          >
            <Mic className="h-4 w-4" strokeWidth={1.7} />
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
      {answersOpen && (
        <SharePicker answersOnly conversationId={conversation.id} onClose={() => setAnswersOpen(false)} onSent={onSent} />
      )}
      {shareOpen && (
        <SharePicker conversationId={conversation.id} onClose={() => setShareOpen(false)} onSent={onSent} />
      )}
      {macroOpen && (
        <MacroPicker conversationId={conversation.id} onClose={() => setMacroOpen(false)} onDone={onSent} />
      )}
      {catalogOpen && (
        <CatalogPicker conversationId={conversation.id} onClose={() => setCatalogOpen(false)} onSent={onSent} />
      )}
    </div>
  );
}
