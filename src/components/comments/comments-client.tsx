"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCheck, ExternalLink, MessageSquareText, Reply, Send, Sparkles, ThumbsUp, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEvents } from "@/components/use-events";
import {
  COMMENT_CHANNEL_LABEL,
  COMMENT_REPLY_MAX,
  COMMENT_STATUS_LABEL,
  AI_REPLY_PROMPT_MAX_LENGTH,
  PUBLIC_REPLY_TEXT_MAX_LENGTH,
  AUTO_DM_KEYWORDS_MAX_LENGTH,
  AUTO_DM_MAX_LENGTH,
  type CommentChannel,
  type CommentSettingsDto,
  type CommentDto,
  type PostPreviewDto,
  type CommentStatus,
} from "@/lib/comments";
import { cn, initials } from "@/lib/utils";
import { PostRulesCard } from "@/components/comments/post-rules-card";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Counts = Record<CommentStatus, number>;
type StatusFilter = CommentStatus | "all";
type ChannelFilter = CommentChannel | "all";

const STATUS_TABS: { id: StatusFilter; label: string }[] = [
  { id: "new", label: "Nuevos" },
  { id: "replied", label: "Respondidos" },
  { id: "done", label: "Atendidos" },
  { id: "all", label: "Todos" },
];

const CHANNEL_TABS: { id: ChannelFilter; label: string }[] = [
  { id: "all", label: "Todos los canales" },
  { id: "facebook", label: "Facebook" },
  { id: "instagram", label: "Instagram" },
];

const CHANNEL_CHIP: Record<CommentChannel, string> = {
  facebook: "bg-[#e7f0ff] text-[#1553c7]",
  instagram: "bg-[#fde8f3] text-[#b0246f]",
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

/**
 * Comentarios de Facebook e Instagram: se monitorean en vivo y se responden en
 * público desde la cuenta del negocio. Llegan por el webhook de Meta.
 */
export function CommentsClient() {
  const [allComments, setAllComments] = useState<CommentDto[]>([]);
  const [counts, setCounts] = useState<Counts>({ new: 0, replied: 0, done: 0 });
  const [status, setStatus] = useState<StatusFilter>("new");
  const [channel, setChannel] = useState<ChannelFilter>("all");
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<"list" | "config">("list");

  // Se traen los 25 más recientes de cada estado una sola vez y los filtros se aplican aquí: cambiar de filtro es
  // instantáneo, sin que la lista muestre lo del filtro anterior mientras llega la respuesta.
  const refetch = useCallback(async () => {
    const res = await fetch("/api/comments").catch(() => null);
    if (res?.ok) {
      const data = (await res.json()) as { comments: CommentDto[]; counts: Counts };
      setAllComments(data.comments);
      setCounts(data.counts);
    }
    setLoaded(true);
  }, []);

  const comments = allComments.filter(
    (c) => (status === "all" || c.status === status) && (channel === "all" || c.channel === channel)
  );

  useEffect(() => {
    void refetch();
  }, [refetch]);

  // Comentario nuevo: la lista se actualiza sola.
  useEvents({ onCommentNew: () => void refetch(), onReconnect: () => void refetch() });

  const [syncing, setSyncing] = useState<CommentChannel | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  /** Respaldo del webhook: lee de Instagram/Facebook los comentarios recientes. */
  async function sync(channelToSync: CommentChannel) {
    setSyncing(channelToSync);
    setSyncMsg(null);
    const res = await fetch(`/api/comments/sync?channel=${channelToSync}`, { method: "POST" }).catch(() => null);
    setSyncing(null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setSyncMsg(data?.error?.message ?? "No se pudo sincronizar");
      return;
    }
    const data = (await res.json()) as { imported: number };
    setSyncMsg(
      data.imported > 0
        ? `${data.imported} comentarios nuevos de ${COMMENT_CHANNEL_LABEL[channelToSync]}`
        : "Sin comentarios nuevos"
    );
    void refetch();
  }

  async function setDone(id: string, next: "new" | "done") {
    await fetch(`/api/comments/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: next }),
    }).catch(() => null);
    void refetch();
  }

  async function remove(id: string) {
    if (!await confirmDialog("¿Borrar este comentario? No se puede deshacer.")) return;
    await fetch(`/api/comments/${id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  const [bulkDeleting, setBulkDeleting] = useState(false);

  async function removeAllVisible() {
    if (comments.length === 0) return;
    if (!await confirmDialog(`¿Borrar los ${comments.length} comentarios de este filtro? No se puede deshacer.`)) return;
    setBulkDeleting(true);
    await Promise.all(comments.map((c) => fetch(`/api/comments/${c.id}`, { method: "DELETE" }).catch(() => null)));
    setBulkDeleting(false);
    void refetch();
  }

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <header className="mb-4">
          <div className="flex flex-wrap items-center gap-2">
            {/* La descripción va a la par de los botones de sincronizar, en la misma fila. */}
            <p className="min-w-0 flex-1 basis-72 text-sm text-muted-foreground">
              Comentarios de tus publicaciones.
            </p>
            {counts.new > 0 && <Badge variant="secondary">{counts.new} nuevos</Badge>}
            <Button
              size="sm"
              variant="outline"
              disabled={syncing !== null}
              onClick={() => void sync("facebook")}
            >
              {syncing === "facebook" ? "Sincronizando…" : "Sincronizar Facebook"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={syncing !== null}
              onClick={() => void sync("instagram")}
            >
              {syncing === "instagram" ? "Sincronizando…" : "Sincronizar Instagram"}
            </Button>
          </div>
          {syncMsg && <p className="mt-1 text-right text-xs text-text-3">{syncMsg}</p>}
        </header>

        <div className="mb-5 inline-flex rounded-lg border p-1">
          {(["list", "config"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium",
                view === v ? "bg-brand text-brand-fg" : "text-muted-foreground hover:bg-accent"
              )}
            >
              {v === "list" ? `Comentarios (${counts.new + counts.replied + counts.done})` : "Configuración de respuestas"}
            </button>
          ))}
        </div>

        {view === "config" && <AutoReplyCard />}

        {view === "list" && (
        <>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setStatus(t.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                status === t.id
                  ? "border-brand bg-brand text-brand-fg"
                  : "border-border-strong bg-background text-text-2 hover:border-text-3"
              )}
            >
              {t.label}
              {t.id !== "all" && (
                <span className="text-xs opacity-80">{counts[t.id]}</span>
              )}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-border" />
          {CHANNEL_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setChannel(t.id)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                channel === t.id
                  ? "border-brand bg-brand text-brand-fg"
                  : "border-border-strong bg-background text-text-2 hover:border-text-3"
              )}
            >
              {t.label}
            </button>
          ))}
          {comments.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-destructive hover:text-destructive"
              disabled={bulkDeleting}
              onClick={() => void removeAllVisible()}
            >
              <Trash2 className="h-3.5 w-3.5" /> {bulkDeleting ? "Borrando…" : `Borrar los ${comments.length}`}
            </Button>
          )}
        </div>

        <div className="min-h-[60vh]">
        {loaded && comments.length === 0 && <EmptyState hasAny={counts.new + counts.replied + counts.done > 0} />}

        <ul className="space-y-3">
          {comments.map((c) => (
            <CommentCard key={c.id} comment={c} onDone={setDone} onDelete={remove} onReplied={() => void refetch()} />
          ))}
        </ul>
        </div>
        </>
        )}
      </div>
    </div>
  );
}

const previewCache = new Map<string, PostPreviewDto | null>();

/** Vista previa de la publicación donde se comentó (a la derecha del comentario). */
function PostPreview({ channel, postId }: { channel: CommentChannel; postId: string }) {
  const key = `${channel}:${postId}`;
  const [preview, setPreview] = useState<PostPreviewDto | null | undefined>(previewCache.get(key));

  useEffect(() => {
    if (previewCache.has(key)) return;
    let alive = true;
    void fetch(`/api/comments/post-preview?channel=${channel}&postId=${encodeURIComponent(postId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { preview: PostPreviewDto | null } | null) => {
        previewCache.set(key, d?.preview ?? null);
        if (alive) setPreview(d?.preview ?? null);
      })
      .catch(() => alive && setPreview(null));
    return () => {
      alive = false;
    };
  }, [key, channel, postId]);

  if (preview === undefined) {
    return <div className="h-24 w-full shrink-0 animate-pulse rounded-md bg-subtle sm:w-44" />;
  }
  if (!preview || (!preview.text && !preview.imageUrl)) return null;

  const body = (
    <>
      {preview.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview.imageUrl} alt="" className="h-24 w-full object-cover" loading="lazy" />
      )}
      <div className="p-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-3">Publicación</p>
        {preview.text && <p className="mt-0.5 line-clamp-3 text-xs text-text-2">{preview.text}</p>}
      </div>
    </>
  );
  const cls = "block w-full shrink-0 overflow-hidden rounded-md border bg-subtle sm:w-44";
  return preview.permalink ? (
    <a href={preview.permalink} target="_blank" rel="noreferrer" className={cn(cls, "hover:border-text-3")}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function EmptyState({ hasAny }: { hasAny: boolean }) {
  return (
    <div className="rounded-lg border border-dashed p-8 text-center">
      <MessageSquareText className="mx-auto mb-2 h-8 w-8 text-text-3" strokeWidth={1.5} />
      <p className="font-medium">
        {hasAny ? "Sin comentarios en este filtro" : "Sin comentarios todavía"}
      </p>
    </div>
  );
}

function CommentCard({
  comment: c,
  onDone,
  onDelete,
  onReplied,
}: {
  comment: CommentDto;
  onDone: (id: string, next: "new" | "done") => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onReplied: () => void;
}) {
  const [replying, setReplying] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liked, setLiked] = useState(c.liked);
  const [liking, setLiking] = useState(false);

  async function toggleLike() {
    setLiking(true);
    setError(null);
    const next = !liked;
    const res = await fetch(`/api/comments/${c.id}/like`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ liked: next }),
    }).catch(() => null);
    setLiking(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo dar «me gusta»");
      return;
    }
    setLiked(next);
  }

  /** Pide al agente un borrador para ESTE comentario, siguiendo la indicación escrita; se edita antes de publicar. */
  async function draftWithAi() {
    setDrafting(true);
    setError(null);
    const res = await fetch(`/api/comments/${c.id}/draft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instructions: instructions.trim() || undefined }),
    }).catch(() => null);
    setDrafting(false);
    const data = (await res?.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null;
    if (!res?.ok || !data?.text) {
      setError(data?.error?.message ?? "No se pudo redactar el borrador");
      return;
    }
    setDraft(data.text);
  }

  async function send() {
    setSending(true);
    setError(null);
    const res = await fetch(`/api/comments/${c.id}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: draft.trim() }),
    }).catch(() => null);
    setSending(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo enviar la respuesta");
      return;
    }
    setDraft("");
    setReplying(false);
    onReplied();
  }

  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-text">
          {initials(c.authorName ?? "?")}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">{c.authorName ?? "Alguien"}</p>
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", CHANNEL_CHIP[c.channel])}>
              {COMMENT_CHANNEL_LABEL[c.channel]}
            </span>
            {c.parentExternalId && (
              <span className="text-xs text-text-3">respuesta en un hilo</span>
            )}
            <span className="text-xs text-text-3">{timeAgo(c.commentedAt)}</span>
            {c.autoDmStatus === "sent" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-tint px-2 py-0.5 text-xs font-semibold text-success-text">
                <Send className="h-3 w-3" /> Mensaje privado enviado
              </span>
            )}
            {c.autoDmStatus === "failed" && (
              <span
                className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-text"
                title={c.autoDmError ?? undefined}
              >
                Mensaje privado no enviado
              </span>
            )}
            {c.autoDmStatus === "skipped" && (
              <span className="text-xs text-text-3" title="Ya se le mandó un mensaje privado en las últimas 24 h">
                Mensaje privado omitido (ya recibió uno)
              </span>
            )}
            {c.aiReplyError && c.status === "new" && (
              <span
                className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-text"
                title={c.aiReplyError}
              >
                Respuesta con IA no publicada: {c.aiReplyError.slice(0, 90)}
              </span>
            )}
            {c.status !== "new" && (
              <Badge variant={c.status === "replied" ? "success" : "secondary"}>
                {COMMENT_STATUS_LABEL[c.status]}
              </Badge>
            )}
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">{c.text}</p>

          {c.replyText && (
            <div className="mt-2 rounded-md border-l-2 border-brand bg-subtle px-3 py-2 text-sm">
              <p className="text-xs font-semibold text-text-3 uppercase">Tu respuesta</p>
              <p className="whitespace-pre-wrap break-words">{c.replyText}</p>
            </div>
          )}

          {replying && (
            <div className="mt-3 space-y-2">
              <Textarea
                rows={3}
                maxLength={COMMENT_REPLY_MAX}
                autoFocus
                placeholder={`Responder en ${COMMENT_CHANNEL_LABEL[c.channel]}…`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="space-y-1.5 rounded-md border border-dashed bg-subtle p-2.5">
                <Label htmlFor={`draft-${c.id}`} className="text-xs">
                  ¿Qué quieres decirle? (opcional) — la IA lo redacta y tú lo revisas
                </Label>
                <div className="flex flex-wrap gap-2">
                  <Input
                    id={`draft-${c.id}`}
                    className="min-w-0 flex-1"
                    maxLength={500}
                    placeholder="Ej.: dile que el sábado sí abrimos y que le escribimos por privado"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                  />
                  <Button size="sm" variant="outline" disabled={drafting || sending} onClick={() => void draftWithAi()}>
                    <Sparkles className="h-3.5 w-3.5" /> {drafting ? "Redactando…" : "Redactar con IA"}
                  </Button>
                </div>
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex gap-2">
                <Button size="sm" disabled={sending || !draft.trim()} onClick={() => void send()}>
                  {sending ? "Enviando…" : "Publicar respuesta"}
                </Button>
                <Button size="sm" variant="ghost" disabled={sending} onClick={() => setReplying(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}

          {!replying && error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          {!replying && (
            <div className="mt-3 flex flex-wrap items-center gap-1">
              {!c.replyText && (
                <Button size="sm" variant="outline" onClick={() => setReplying(true)}>
                  <Reply className="h-3.5 w-3.5" /> Responder
                </Button>
              )}
              {c.channel === "facebook" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={liking}
                  aria-pressed={liked}
                  className={cn(liked && "text-brand-text")}
                  onClick={() => void toggleLike()}
                >
                  <ThumbsUp className="h-3.5 w-3.5" /> {liked ? "Te gusta" : "Me gusta"}
                </Button>
              )}
              {c.status === "done" ? (
                <Button size="sm" variant="ghost" onClick={() => void onDone(c.id, "new")}>
                  <Undo2 className="h-3.5 w-3.5" /> Reabrir
                </Button>
              ) : (
                c.status === "new" && (
                  <Button size="sm" variant="ghost" onClick={() => void onDone(c.id, "done")}>
                    <CheckCheck className="h-3.5 w-3.5" /> Marcar como atendido
                  </Button>
                )
              )}
              <Button
                size="sm"
                variant="ghost"
                className={cn("text-destructive hover:text-destructive", !c.permalink && "ml-auto")}
                onClick={() => void onDelete(c.id)}
              >
                <Trash2 className="h-3.5 w-3.5" /> Borrar
              </Button>
              {c.permalink && (
                <a
                  href={c.permalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto inline-flex items-center gap-1 text-xs text-brand-text underline"
                >
                  <ExternalLink className="h-3 w-3" /> Ver en {COMMENT_CHANNEL_LABEL[c.channel]}
                </a>
              )}
            </div>
          )}
        </div>
        {c.postId && <PostPreview channel={c.channel} postId={c.postId} />}
      </div>
    </li>
  );
}

/**
 * Mensaje privado automático: cuando alguien comenta, le llega un mensaje a su
 * bandeja (la "respuesta privada" de Meta). Apagado por defecto.
 */
function AutoReplyCard() {
  const [settings, setSettings] = useState<CommentSettingsDto | null>(null);
  const [text, setText] = useState("");
  const [keywords, setKeywords] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [publicText, setPublicText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/comments/settings").catch(() => null);
    // Un agente (no administrador) no configura esto: la tarjeta no se muestra.
    if (res?.status === 403) return setForbidden(true);
    if (!res?.ok) return;
    const data = (await res.json()) as { settings: CommentSettingsDto };
    setSettings(data.settings);
    setText(data.settings.autoDmText ?? "");
    setKeywords(data.settings.autoDmKeywords ?? "");
    setAiPrompt(data.settings.aiReplyPrompt ?? "");
    setPublicText(data.settings.publicReplyText ?? "");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function put(body: Record<string, unknown>, ok: string) {
    setBusy(true);
    setError(null);
    setMsg(null);
    const res = await fetch("/api/comments/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError("No se pudo guardar");
      return;
    }
    setMsg(ok);
    await load();
  }

  if (forbidden) {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Solo el propietario y los administradores pueden configurar las respuestas automáticas.
      </p>
    );
  }
  if (!settings) return null;
  const changed =
    text.trim() !== (settings.autoDmText ?? "") || keywords.trim() !== (settings.autoDmKeywords ?? "");
  const aiPromptChanged = aiPrompt.trim() !== (settings.aiReplyPrompt ?? "");
  const publicTextChanged = publicText.trim() !== (settings.publicReplyText ?? "");
  const usesAi = settings.publicReplyMode === "ia" || (settings.autoDmEnabled && settings.autoDmMode === "ia");

  const status = (on: boolean) => (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs font-semibold",
        on ? "bg-success-soft text-success-text" : "bg-muted text-text-2"
      )}
    >
      {on ? "Encendido" : "Apagado"}
    </span>
  );
  const dmChannels = [settings.autoDmFacebook && "Facebook", settings.autoDmInstagram && "Instagram"].filter(Boolean).join(" e ");

  return (
    <div className="mb-5 space-y-3">
      <CollapsibleCard
        title={
          <span className="flex flex-wrap items-center gap-2">
            1 · Respuesta al comentario (pública) {status(settings.publicReplyMode !== "off")}
            {settings.publicReplyMode !== "off" && (
              <span className="text-xs font-normal text-muted-foreground">
                {settings.publicReplyMode === "ia" ? "Con IA" : "Texto fijo"}
              </span>
            )}
          </span>
        }
        description="Lo que se publica bajo el comentario."
      >
        <ModeChoice
          label="Respuesta pública"
          value={settings.publicReplyMode}
          disabled={busy}
          options={[
            { value: "off", label: "Apagada" },
            { value: "ia", label: "Con IA", hint: "Tu agente responde en corto." },
            { value: "fijo", label: "Texto fijo", hint: "Siempre el mismo texto." },
          ]}
          onChange={(v) => void put({ publicReplyMode: v }, "Guardado")}
        />

        {settings.publicReplyMode === "fijo" && (
          <div className="space-y-1.5">
            <Label htmlFor="public-reply-text">Respuesta pública que se publica</Label>
            <Textarea
              id="public-reply-text"
              rows={3}
              maxLength={PUBLIC_REPLY_TEXT_MAX_LENGTH}
              placeholder={settings.defaultPublicReplyText}
              value={publicText}
              onChange={(e) => setPublicText(e.target.value)}
            />
            <p className="text-xs text-text-3">
              Usa <code>{"{nombre}"}</code> para saludar. Sin precios ni teléfonos.
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !publicTextChanged}
              onClick={() => void put({ publicReplyText: publicText.trim() || null }, "Guardado")}
            >
              Guardar respuesta
            </Button>
          </div>
        )}

        {usesAi && (
          <div className="space-y-1.5">
            <Label htmlFor="ai-reply-prompt">Instrucciones para la IA (opcional)</Label>
            <Textarea
              id="ai-reply-prompt"
              rows={4}
              maxLength={AI_REPLY_PROMPT_MAX_LENGTH}
              placeholder={
                "Ej: Responde breve y con buen humor."
              }
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
            />
            <p className="text-xs text-text-3">
              Vacío = comportamiento normal.
            </p>
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !aiPromptChanged}
                onClick={() => void put({ aiReplyPrompt: aiPrompt.trim() || null }, "Guardado")}
              >
                Guardar
              </Button>
              {error && <span className="text-xs text-destructive">{error}</span>}
              {msg && !error && <span className="text-xs text-primary">{msg} ✓</span>}
            </div>
          </div>
        )}
      </CollapsibleCard>

      <CollapsibleCard
        title={
          <span className="flex flex-wrap items-center gap-2">
            2 · Mensaje privado automático {status(settings.autoDmEnabled)}
            {settings.autoDmEnabled && dmChannels && (
              <span className="text-xs font-normal text-muted-foreground">{dmChannels}</span>
            )}
          </span>
        }
        description="Mensaje directo a quien comenta."
      >
        <label className="flex items-center gap-3 text-sm font-medium">
          <button
            role="switch"
            aria-checked={settings.autoDmEnabled}
            aria-label="Mensaje privado automático"
            disabled={busy}
            onClick={() =>
              void put({ autoDmEnabled: !settings.autoDmEnabled }, settings.autoDmEnabled ? "Apagado" : "Encendido")
            }
            className={cn(
              "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
              settings.autoDmEnabled ? "bg-brand" : "bg-border-strong"
            )}
          >
            <span
              className={cn(
                "absolute left-0 top-0.5 h-5 w-5 rounded-full bg-knob shadow-sm transition-transform",
                settings.autoDmEnabled ? "translate-x-5" : "translate-x-0.5"
              )}
            />
          </button>
          Mandar un mensaje privado a quien comente
        </label>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <span className="text-xs text-muted-foreground">En:</span>
          {(
            [
              { key: "autoDmFacebook", label: "Facebook" },
              { key: "autoDmInstagram", label: "Instagram" },
            ] as const
          ).map((c) => (
            <label key={c.key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border-strong"
                checked={settings[c.key]}
                disabled={busy}
                onChange={(e) => void put({ [c.key]: e.target.checked }, "Guardado")}
              />
              {c.label}
            </label>
          ))}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="auto-dm-keywords">Solo si el comentario contiene… (opcional)</Label>
          <Input
            id="auto-dm-keywords"
            maxLength={AUTO_DM_KEYWORDS_MAX_LENGTH}
            placeholder="precio, info, quiero, cotización"
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
          />
          <p className="text-xs text-text-3">
            Separadas por coma. Vacío = a todos.
          </p>
        </div>

        <ModeChoice
          label="Quién redacta el mensaje"
          value={settings.autoDmMode}
          disabled={busy}
          options={[
            { value: "fijo", label: "Texto fijo", hint: "Mismo mensaje para todos." },
            { value: "ia", label: "Con IA", hint: "Tu agente lo redacta." },
          ]}
          onChange={(v) => void put({ autoDmMode: v }, "Guardado")}
        />

        <div className="space-y-1.5">
          <Label htmlFor="auto-dm-text">
            {settings.autoDmMode === "ia" ? "Mensaje de respaldo" : "Mensaje privado que recibe"}
          </Label>
          <Textarea
            id="auto-dm-text"
            rows={3}
            maxLength={AUTO_DM_MAX_LENGTH}
            placeholder={settings.defaultAutoDmText}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-xs text-text-3">
            Usa <code>{"{nombre}"}</code> para saludar.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !changed}
            onClick={() =>
              void put(
                { autoDmText: text.trim() || null, autoDmKeywords: keywords.trim() || null },
                "Guardado"
              )
            }
          >
            Guardar mensaje
          </Button>
          {error && <span className="text-xs text-destructive">{error}</span>}
          {msg && !error && <span className="text-xs text-primary">{msg} ✓</span>}
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        title={
          <span className="flex flex-wrap items-center gap-2">
            3 · Reacciones automáticas {status(settings.reactionMessageMode !== "off" || settings.reactionCommentMode !== "off")}
          </span>
        }
        description="El agente reacciona solo a mensajes y comentarios; tú también puedes hacerlo a mano."
      >
        <ModeChoice
          label="Reacciones a mensajes"
          value={settings.reactionMessageMode}
          disabled={busy}
          options={[
            { value: "off", label: "Apagadas" },
            { value: "gracias", label: "Solo agradecimientos", hint: "❤️ o 👍 cuando el cliente da las gracias, confirma o se despide. Messenger e Instagram." },
            { value: "todo", label: "A todos", hint: "👍 a cada mensaje del cliente (❤️ si agradece). Nunca a una queja." },
          ]}
          onChange={(v) => void put({ reactionMessageMode: v }, "Guardado")}
        />
        <ModeChoice
          label="Me gusta a comentarios de Facebook"
          value={settings.reactionCommentMode}
          disabled={busy}
          options={[
            { value: "off", label: "Apagado" },
            { value: "positivos", label: "Solo positivos", hint: "Elogios y agradecimientos claros; nunca preguntas ni quejas." },
            { value: "todos", label: "A todos", hint: "A todo comentario nuevo, menos quejas. Instagram no permite «me gusta» por API." },
          ]}
          onChange={(v) => void put({ reactionCommentMode: v }, "Guardado")}
        />
        {error && <span className="text-xs text-destructive">{error}</span>}
        {msg && !error && <span className="text-xs text-primary">{msg} ✓</span>}
      </CollapsibleCard>

      <PostRulesCard renderPreview={(ch, id) => <PostPreview channel={ch} postId={id} />} />
    </div>
  );
}

/** Selector de 2–3 opciones (apagado / IA / texto fijo) con la pista de la opción elegida debajo. */
function ModeChoice<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; hint?: string }[];
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <div className="space-y-1.5">
      <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            disabled={disabled}
            onClick={() => o.value !== value && onChange(o.value)}
            className={cn(
              "rounded px-3 py-1 text-xs font-semibold disabled:opacity-50",
              o.value === value ? "bg-foreground text-background" : "text-text-3 hover:text-foreground"
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      {current?.hint && <p className="text-xs text-text-3">{current.hint}</p>}
    </div>
  );
}
