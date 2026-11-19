"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AI_REPLY_PROMPT_MAX_LENGTH,
  AUTO_DM_KEYWORDS_MAX_LENGTH,
  AUTO_DM_MAX_LENGTH,
  COMMENT_CHANNEL_LABEL,
  PUBLIC_REPLY_TEXT_MAX_LENGTH,
  type CommentChannel,
} from "@/lib/comments";
import type { PostRule } from "@/lib/comment-post-rule";
import { cn } from "@/lib/utils";

type PostRow = { channel: CommentChannel; postId: string; rule: PostRule | null };

const GENERAL = "general";
type PublicChoice = typeof GENERAL | "off" | "ia" | "fijo";
type DmChoice = typeof GENERAL | "off" | "ia" | "fijo";

const EMPTY: PostRule = {
  publicReplyMode: null,
  publicReplyText: null,
  aiReplyPrompt: null,
  autoDmMode: null,
  autoDmText: null,
  keywords: null,
};

/** Resumen corto de lo que esa publicación hace distinto, para verlo sin abrirla. */
function summary(rule: PostRule | null): string | null {
  if (!rule) return null;
  const parts: string[] = [];
  if (rule.keywords) parts.push(`Solo si dice: ${rule.keywords}`);
  if (rule.publicReplyMode) {
    parts.push(
      `Pública: ${rule.publicReplyMode === "off" ? "apagada" : rule.publicReplyMode === "ia" ? "con IA" : "texto propio"}`
    );
  } else if (rule.aiReplyPrompt) parts.push("Pública: instrucciones propias");
  if (rule.autoDmMode) {
    parts.push(`Privado: ${rule.autoDmMode === "off" ? "apagado" : rule.autoDmMode === "ia" ? "con IA" : "texto propio"}`);
  }
  return parts.length ? parts.join(" · ") : "Regla propia";
}

/**
 * «Reglas por publicación»: una publicación en particular puede responder distinto al resto (otro texto fijo, otras
 * instrucciones para la IA, o su propio mensaje privado). Lo que no se toca queda «igual que lo general».
 */
export function PostRulesCard({
  renderPreview,
}: {
  /** Vista previa de la publicación (foto y texto), que ya sabe pintar la pantalla de Comentarios. */
  renderPreview: (channel: CommentChannel, postId: string) => ReactNode;
}) {
  const [posts, setPosts] = useState<PostRow[] | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/comments/post-rules").catch(() => null);
    if (!res?.ok) return;
    setPosts(((await res.json()) as { posts: PostRow[] }).posts);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const withRule = posts?.filter((p) => p.rule).length ?? 0;

  return (
    <CollapsibleCard
      title={
        <span className="flex flex-wrap items-center gap-2">
          4 · Reglas por publicación
          {withRule > 0 && (
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-text">
              {withRule} con regla propia
            </span>
          )}
        </span>
      }
      description="Haz que una publicación en específico responda distinto al resto."
    >
      {posts === null ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : posts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Aún no hay publicaciones. Aparecen aquí las que subes desde Publicaciones y las que ya tienen comentarios.
        </p>
      ) : (
        <ul className="space-y-3">
          {posts.map((p) => (
            <PostRuleRow
              key={`${p.channel}:${p.postId}`}
              post={p}
              preview={renderPreview(p.channel, p.postId)}
              onChanged={() => void load()}
            />
          ))}
        </ul>
      )}
    </CollapsibleCard>
  );
}

function PostRuleRow({ post, preview, onChanged }: { post: PostRow; preview: ReactNode; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [rule, setRule] = useState<PostRule>(post.rule ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Si la regla cambia desde afuera (recarga), se vuelve a leer.
  useEffect(() => {
    setRule(post.rule ?? EMPTY);
  }, [post.rule]);

  const publicChoice: PublicChoice = rule.publicReplyMode ?? GENERAL;
  const dmChoice: DmChoice = rule.autoDmMode ?? GENERAL;
  const label = summary(post.rule);

  async function call(method: "PUT" | "DELETE", body: Record<string, unknown>, ok: string) {
    setBusy(true);
    setError(null);
    setMsg(null);
    const res = await fetch("/api/comments/post-rules", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError("No se pudo guardar");
      return;
    }
    setMsg(ok);
    onChanged();
  }

  const save = () => call("PUT", { channel: post.channel, postId: post.postId, ...rule }, "Guardado");
  const reset = () => {
    setRule(EMPTY);
    return call("DELETE", { channel: post.channel, postId: post.postId }, "Vuelve a lo general");
  };

  const usesAi = rule.publicReplyMode === "ia" || rule.autoDmMode === "ia" || (!rule.publicReplyMode && !!rule.aiReplyPrompt);

  return (
    <li className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
        {preview}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-3">
              {COMMENT_CHANNEL_LABEL[post.channel]}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-semibold",
                label ? "bg-brand-soft text-brand-text" : "bg-muted text-text-2"
              )}
            >
              {label ?? "Igual que lo general"}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>
            {open ? "Cerrar" : label ? "Editar regla" : "Configurar"}
          </Button>
        </div>
      </div>

      {open && (
        <div className="mt-3 space-y-4 border-t pt-3">
          <div className="space-y-1.5">
            <Label htmlFor={`pr-kw-${post.postId}`}>Responder solo a quien comente… (opcional)</Label>
            <Input
              id={`pr-kw-${post.postId}`}
              maxLength={AUTO_DM_KEYWORDS_MAX_LENGTH}
              placeholder="hola, saludos, info"
              value={rule.keywords ?? ""}
              onChange={(e) => setRule({ ...rule, keywords: e.target.value })}
            />
            <p className="text-xs text-text-3">
              Separadas por coma; no importan mayúsculas ni acentos. Quien comente otra cosa en esta publicación no recibe
              respuesta automática. Vacío = todos los comentarios.
            </p>
          </div>
          <Choice
            label="Respuesta pública en esta publicación"
            value={publicChoice}
            disabled={busy}
            options={[
              { value: GENERAL, label: "Igual que lo general" },
              { value: "off", label: "Apagada" },
              { value: "ia", label: "Con IA" },
              { value: "fijo", label: "Texto propio" },
            ]}
            onChange={(v) => setRule({ ...rule, publicReplyMode: v === GENERAL ? null : v })}
          />

          {rule.publicReplyMode === "fijo" && (
            <div className="space-y-1.5">
              <Label htmlFor={`pr-text-${post.postId}`}>Respuesta pública solo para esta publicación</Label>
              <Textarea
                id={`pr-text-${post.postId}`}
                rows={3}
                maxLength={PUBLIC_REPLY_TEXT_MAX_LENGTH}
                placeholder="¡Gracias por tu comentario, {nombre}! …"
                value={rule.publicReplyText ?? ""}
                onChange={(e) => setRule({ ...rule, publicReplyText: e.target.value })}
              />
              <p className="text-xs text-text-3">
                Usa <code>{"{nombre}"}</code> para saludar. Sin precios ni teléfonos.
              </p>
            </div>
          )}

          <Choice
            label="Mensaje privado en esta publicación"
            value={dmChoice}
            disabled={busy}
            options={[
              { value: GENERAL, label: "Igual que lo general" },
              { value: "off", label: "No mandar" },
              { value: "ia", label: "Con IA" },
              { value: "fijo", label: "Texto propio" },
            ]}
            onChange={(v) => setRule({ ...rule, autoDmMode: v === GENERAL ? null : v })}
          />

          {rule.autoDmMode === "fijo" && (
            <div className="space-y-1.5">
              <Label htmlFor={`pr-dm-${post.postId}`}>Mensaje privado solo para esta publicación</Label>
              <Textarea
                id={`pr-dm-${post.postId}`}
                rows={3}
                maxLength={AUTO_DM_MAX_LENGTH}
                placeholder="¡Hola {nombre}! Gracias por escribir sobre esta publicación…"
                value={rule.autoDmText ?? ""}
                onChange={(e) => setRule({ ...rule, autoDmText: e.target.value })}
              />
              <p className="text-xs text-text-3">
                Funciona aunque el mensaje privado general esté apagado. Usa <code>{"{nombre}"}</code> para saludar.
              </p>
            </div>
          )}

          {(usesAi || rule.aiReplyPrompt) && (
            <div className="space-y-1.5">
              <Label htmlFor={`pr-ai-${post.postId}`}>Instrucciones para la IA en esta publicación</Label>
              <Textarea
                id={`pr-ai-${post.postId}`}
                rows={3}
                maxLength={AI_REPLY_PROMPT_MAX_LENGTH}
                placeholder="Ej.: Es el sorteo del viernes. Agradece, explica que se avisa al ganador por mensaje y no prometas premios."
                value={rule.aiReplyPrompt ?? ""}
                onChange={(e) => setRule({ ...rule, aiReplyPrompt: e.target.value })}
              />
              <p className="text-xs text-text-3">
                Se suman a las instrucciones generales; en caso de choque mandan estas. Vacío = las generales.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" disabled={busy} onClick={() => void save()}>
              Guardar regla
            </Button>
            {post.rule && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void reset()}>
                Quitar regla
              </Button>
            )}
            {error && <span className="text-xs text-destructive">{error}</span>}
            {msg && !error && <span className="text-xs text-primary">{msg} ✓</span>}
          </div>
        </div>
      )}
    </li>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-md border p-0.5">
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
    </div>
  );
}
