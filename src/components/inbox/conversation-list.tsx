"use client";

import { conversationAutomation } from "@/lib/conversation-automation";
import type { ConversationDto } from "@/lib/types";
import { useEffect, useRef, useState } from "react";
import { AlarmClock, ChevronDown, Search, Sparkles, UserRound, X } from "lucide-react";
import { PriorityBadge } from "@/components/pipeline/priority-picker";
import { formatMoneyCents } from "@/lib/money";
import { formatWaiting, overdueMinutes } from "@/lib/inbox-sla";
import type { InboxPageData, InboxParams } from "./use-inbox-list";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { cn } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { TagChip } from "@/components/tags/tag-chip";
import { AlertDot } from "@/components/alert-dot";
import { StageBadge } from "@/components/stage-badge";
import { AdWindowBadge } from "@/components/inbox/ad-window-badge";
import { formatTime, previewText } from "./helpers";

/* Puntos de etapa con la paleta de la landing: azul, ámbar, verde WhatsApp. */

function EmptyState({ onSeeded }: { onSeeded: () => void }) {
  const [seeding, setSeeding] = useState(false);
  const [failed, setFailed] = useState(false);

  async function seed() {
    setSeeding(true);
    const res = await fetch("/api/seed/demo", { method: "POST" }).catch(
      () => null
    );
    setSeeding(false);
    if (res?.ok) onSeeded();
    else setFailed(true);
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="font-serif text-[21px] italic leading-tight text-foreground">
        Sin conversaciones todavía
      </p>
      <p className="text-xs text-text-3">
        Cuando alguien escriba a tu número de WhatsApp, su conversación
        aparecerá aquí en tiempo real.
      </p>
      {!failed && (
        <Button
          size="sm"
          variant="outline"
          disabled={seeding}
          onClick={() => void seed()}
        >
          <Sparkles className="h-4 w-4" strokeWidth={1.7} />
          {seeding ? "Cargando demo…" : "Cargar datos de demostración"}
        </Button>
      )}
    </div>
  );
}

export function ConversationList({
  data,
  channels,
  selectedId,
  onSelect,
  onSeeded,
  compact = false,
  onToggleCompact,
  onParamsChange,
  onLoadMore,
  loadingMore,
}: {
  /** Página cargada + contadores, opciones de selectores y si hay más (todo del servidor). */
  data: InboxPageData | null;
  /** La lista cambió de filtro/búsqueda: el padre vuelve a pedir al servidor. */
  onParamsChange: (p: InboxParams) => void;
  onLoadMore: () => void;
  loadingMore: boolean;
  /** Canales encendidos en esta instancia (ADR-001). */
  channels: readonly Channel[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onSeeded: () => void;
  /** Lista contraída: solo avatar y nombre. La decide el padre (ancho de la columna). */
  compact?: boolean;
  /** Doble clic en la lista (fuera de buscador, filtros y selectores). */
  onToggleCompact?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "mine" | "unassigned" | "overdue" | "window" | "ad" | "blocked">("all");
  const [stage, setStage] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [inbox, setInbox] = useState<Channel | "all">("all");
  // Los filtros ocupan mucho de la lista: van contraídos por defecto (se recuerda lo que elija cada persona).
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("inbox-filters-open") === "1") setFiltersOpen(true);
    } catch {
      /* sin almacenamiento: queda contraído */
    }
  }, []);
  function toggleFilters() {
    setFiltersOpen((o) => {
      try {
        localStorage.setItem("inbox-filters-open", o ? "0" : "1");
      } catch {
        /* no pasa nada: solo no se recuerda */
      }
      return !o;
    });
  }
  const filtersActive = filter !== "all" || stage !== "all" || tagFilter !== "all";
  const inputRef = useRef<HTMLInputElement>(null);

  /**
   * Rescate de lo tecleado ANTES de que hidratara el JS. La caja se pinta en
   * el HTML del servidor, así que se puede escribir en ella mientras carga la
   * página; al montar, React la dejaba vacía y esas pulsaciones se perdían en
   * silencio (el usuario veía la lista entera "sin filtrar"). Por eso el input
   * es NO controlado: el DOM manda y aquí solo adoptamos su valor.
   */
  useEffect(() => {
    const typed = inputRef.current?.value ?? "";
    if (typed) setQuery(typed);
  }, []);

  const loading = data === null;
  const visible = data?.conversations ?? [];
  const counts = data?.counts;
  const stages = data?.stages ?? [];
  const tagOptions = data?.tags ?? [];
  const nowMs = Date.now();
  // Con un solo canal encendido no hay bandejas que distinguir: ni marca en
  // los renglones ni filtro. La pantalla queda exactamente como antes de 014.
  const multiChannel = channels.length > 1;
  const inboxCount = (ch: Channel) => counts?.perChannel[ch] ?? 0;

  // El servidor hace el filtrado: cada cambio de filtro/búsqueda pide otra página.
  // La búsqueda espera 250 ms a que termines de teclear; los botones, no.
  const paramsRef = useRef({ query, filter, stage, tagFilter, inbox });
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const typed = paramsRef.current.query !== query;
    paramsRef.current = { query, filter, stage, tagFilter, inbox };
    const t = setTimeout(
      () => onParamsChange({ q: query, filter, stage, tag: tagFilter, inbox }),
      typed ? 250 : 0
    );
    return () => clearTimeout(t);
    // onParamsChange es estable en el padre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filter, stage, tagFilter, inbox]);

  // Al llegar al final de la lista se trae la siguiente página.
  const sentinelRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !data?.hasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onLoadMore();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [data?.hasMore, data?.conversations.length, onLoadMore]);

  function clearQuery() {
    if (inputRef.current) inputRef.current.value = "";
    setQuery("");
    inputRef.current?.focus();
  }

  return (
    <div
      className="flex h-full flex-col"
      onDoubleClick={(e) => {
        if (!onToggleCompact) return;
        if ((e.target as HTMLElement).closest("input, select, textarea, [data-no-compact]")) return;
        onToggleCompact();
      }}
    >
      {compact ? (
        <header className="flex items-center justify-between gap-2 border-b px-3 py-3">
          <h2 className="text-[15px] font-bold tracking-tight">Bandeja</h2>
          <span className="font-mono text-xs text-text-3">{counts?.all ?? 0}</span>
        </header>
      ) : (
      <header className="border-b px-4 pb-3 pt-4">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-[17px] font-bold tracking-tight">Bandeja</h2>
          <span className="font-mono text-xs text-text-3">{counts?.all ?? 0}</span>
          {multiChannel && (
            <div className="ml-auto flex items-center gap-1" data-no-compact>
              {channels.map((ch) => {
                const on = inbox === ch;
                return (
                  <button
                    key={ch}
                    onClick={() => setInbox(on ? "all" : ch)}
                    aria-pressed={on}
                    title={
                      on
                        ? "Ver todas las bandejas"
                        : `Ver solo ${CHANNEL_LABEL[ch]}`
                    }
                    className={cn(
                      "flex items-center gap-1 rounded-full border py-[3px] pl-[5px] pr-2 text-xs font-medium transition-colors",
                      on
                        ? "border-brand bg-brand-veil text-foreground"
                        : "text-text-3 hover:bg-accent",
                      inbox !== "all" && !on && "opacity-45"
                    )}
                  >
                    <ChannelBadge
                      channel={ch}
                      className="h-[13px] w-[13px] rounded-[4px]"
                    />
                    {inboxCount(ch)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border-strong bg-background px-3.5 py-[7px] shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft">
          <Search className="h-4 w-4 shrink-0 text-text-3" strokeWidth={1.7} />
          <input
            ref={inputRef}
            placeholder="Buscar por nombre o teléfono…"
            aria-label="Buscar conversación"
            defaultValue=""
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-text-3"
          />
          {query && (
            <button
              onClick={clearQuery}
              aria-label="Limpiar búsqueda"
              className="shrink-0 rounded-full p-0.5 text-text-3 hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
        </div>
      </header>
      )}

      {!compact && (
      <div className="border-b px-4 py-1.5" data-no-compact>
        <button
          type="button"
          onClick={toggleFilters}
          aria-expanded={filtersOpen}
          aria-controls="inbox-filters"
          className="flex w-full items-center justify-between gap-2 rounded-md py-1 text-xs font-semibold text-text-2 hover:text-foreground"
        >
          <span className="flex items-center gap-2">
            Filtros
            {filtersActive && !filtersOpen && <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-label="Hay filtros activos" />}
          </span>
          <ChevronDown className={cn("h-4 w-4 transition-transform", filtersOpen && "rotate-180")} strokeWidth={1.8} />
        </button>
      </div>
      )}
      {!compact && filtersOpen && (
      <div id="inbox-filters" className="space-y-2 border-b px-4 py-2.5" data-no-compact>
      {/* Filtros en UNA fila que se desliza (sin saltos de renglón disparejos) y, debajo, los selectores al mismo ancho. */}
      <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(
          [
            { id: "all", label: "Todas", count: counts?.all ?? 0 },
            { id: "unread", label: "No leídas", count: counts?.unread ?? 0 },
            { id: "mine", label: "Mías", count: counts?.mine ?? 0 },
            { id: "unassigned", label: "Sin asignar", count: counts?.unassigned ?? 0 },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-[5px] text-xs font-semibold transition-colors",
              filter === f.id
                ? "border-brand bg-brand text-brand-fg"
                : "border-border-strong bg-background text-text-2 hover:border-text-3"
            )}
          >
            {f.label}
            <span
              className={cn(
                "rounded-full px-1.5 text-xs",
                filter === f.id ? "bg-brand-veil" : "bg-secondary text-text-3"
              )}
            >
              {f.count}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* «Sin respuesta» va junto a los selectores: en la fila deslizable se cortaba. */}
        <button
          onClick={() => setFilter("overdue")}
          className={cn(
            "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-[5px] text-xs font-semibold transition-colors",
            filter === "overdue"
              ? "border-brand bg-brand text-brand-fg"
              : "border-border-strong bg-background text-text-2 hover:border-text-3"
          )}
        >
          Sin respuesta
          <span
            className={cn(
              "rounded-full px-1.5 text-xs",
              filter === "overdue" ? "bg-brand-veil" : "bg-secondary text-text-3"
            )}
          >
            {counts?.overdue ?? 0}
          </span>
        </button>
        <button
          onClick={() => setFilter("window")}
          className={cn(
            "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-[5px] text-xs font-semibold transition-colors",
            filter === "window"
              ? "border-brand bg-brand text-brand-fg"
              : "border-border-strong bg-background text-text-2 hover:border-text-3"
          )}
        >
          En ventana 24 h
          <span
            className={cn(
              "rounded-full px-1.5 text-xs",
              filter === "window" ? "bg-brand-veil" : "bg-secondary text-text-3"
            )}
          >
            {counts?.window ?? 0}
          </span>
        </button>
        {/* Conversaciones que llegaron por un anuncio y siguen dentro de sus 72 h gratis. */}
        <button
          onClick={() => setFilter("ad")}
          title="Llegaron por un anuncio: Meta no cobra los mensajes que les mandes durante 72 h"
          className={cn(
            "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-[5px] text-xs font-semibold transition-colors",
            filter === "ad"
              ? "border-brand bg-brand text-brand-fg"
              : "border-border-strong bg-background text-text-2 hover:border-text-3"
          )}
        >
          Anuncio 72 h
          <span
            className={cn(
              "rounded-full px-1.5 text-xs",
              filter === "ad" ? "bg-brand-veil" : "bg-secondary text-text-3"
            )}
          >
            {counts?.ad ?? 0}
          </span>
        </button>
        {/* «Bloqueados» también va aquí: al final de la fila deslizable quedaba fuera de vista. */}
        {((counts?.blocked ?? 0) > 0 || filter === "blocked") && (
          <button
            onClick={() => setFilter("blocked")}
            className={cn(
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-[5px] text-xs font-semibold transition-colors",
              filter === "blocked"
                ? "border-brand bg-brand text-brand-fg"
                : "border-border-strong bg-background text-text-2 hover:border-text-3"
            )}
          >
            Bloqueados
            <span
              className={cn(
                "rounded-full px-1.5 text-xs",
                filter === "blocked" ? "bg-brand-veil" : "bg-secondary text-text-3"
              )}
            >
              {counts?.blocked ?? 0}
            </span>
          </button>
        )}
      </div>
      {/* Los selectores van en su propio renglón: así cada uno conserva su ancho. */}
      <div className="flex items-center gap-2">
        {tagOptions.length > 0 && (
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            aria-label="Filtrar por etiqueta"
            className={cn(
              "min-w-0 flex-1 truncate rounded-full border px-2 py-[5px] text-xs font-semibold transition-colors",
              tagFilter === "all"
                ? "border-border-strong bg-background text-text-2 hover:border-text-3"
                : "border-brand bg-brand text-brand-fg"
            )}
          >
            <option value="all">Toda etiqueta</option>
            {tagOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}

        {stages.length > 0 && (
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            aria-label="Filtrar por etapa del embudo"
            className={cn(
              "min-w-0 flex-1 truncate rounded-full border px-2 py-[5px] text-xs font-semibold transition-colors",
              stage === "all"
                ? "border-border-strong bg-background text-text-2 hover:border-text-3"
                : "border-brand bg-brand text-brand-fg"
            )}
          >
            <option value="all">Toda etapa</option>
            {stages.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
      </div>
      </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <p className="p-6 text-center text-xs text-text-3">Cargando…</p>
        ) : (counts?.all ?? 0) + (counts?.blocked ?? 0) === 0 && !query && stage === "all" && tagFilter === "all" ? (
          <EmptyState onSeeded={onSeeded} />
        ) : visible.length === 0 ? (
          <p className="p-6 text-center text-xs text-text-3">
            Sin resultados para este filtro.
          </p>
        ) : (
          <ul>
            {visible.map((c) => {
              const unread = c.unreadCount > 0;
              const active = selectedId === c.id;
              return (
                <li key={c.id} className="relative border-b border-border">
                  {active && (
                    <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" />
                  )}
                  {compact ? (
                  <button
                    onClick={() => onSelect(c.id)}
                    title={c.contact.name}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors",
                      active ? "bg-[var(--bg-active)]" : "hover:bg-subtle"
                    )}
                  >
                    <span className="relative shrink-0">
                      <ContactAvatar name={c.contact.name} seed={c.contact.id} photoUrl={c.contact.photoUrl} size="sm" />
                      {c.windowOpen && (
                        <span className="absolute bottom-0 right-0 h-[9px] w-[9px] rounded-full border-2 border-background bg-success" />
                      )}
                    </span>
                    <span className={cn("min-w-0 flex-1 truncate text-[13px]", unread ? "font-[680]" : "font-semibold")}>
                      {c.contact.name}
                    </span>
                    {unread && (
                      <span className="flex h-[17px] min-w-[17px] shrink-0 items-center justify-center rounded-full bg-brand px-1 text-xs font-semibold text-brand-fg">
                        {c.unreadCount}
                      </span>
                    )}
                  </button>
                  ) : (
                  <button
                    onClick={() => onSelect(c.id)}
                    className={cn(
                      "flex w-full items-start gap-[11px] px-4 py-[var(--row-py)] text-left transition-colors",
                      active ? "bg-[var(--bg-active)]" : "hover:bg-subtle"
                    )}
                  >
                    <span className="relative shrink-0">
                      <ContactAvatar name={c.contact.name} seed={c.contact.id} photoUrl={c.contact.photoUrl} size="lg" />
                      {c.windowOpen && (
                        <span className="absolute bottom-0 right-0 h-[11px] w-[11px] rounded-full border-[2.5px] border-background bg-success" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          {multiChannel && <ChannelBadge channel={c.channel} />}
                          <span
                            className={cn(
                              "truncate text-sm",
                              unread ? "font-[680]" : "font-semibold"
                            )}
                          >
                            {c.contact.name}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-xs tracking-[0.02em]",
                            unread ? "font-semibold text-brand" : "text-text-3"
                          )}
                        >
                          {formatTime(c.lastMessageAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-[13px]",
                            unread ? "font-medium text-text-2" : "text-text-3"
                          )}
                        >
                          {previewText(c.preview)}
                        </span>
                        {unread && (
                          <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-brand-fg">
                            {c.unreadCount}
                          </span>
                        )}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {c.stageName && <StageBadge name={c.stageName} />}
                        <AutomationChips c={c} />
                        <AdWindowBadge until={c.adWindowUntil} compact />
                        {c.tags.slice(0, 3).map((t) => (
                          <TagChip key={t.id} tag={t} className="shrink-0" />
                        ))}
                        {c.tags.length > 3 && (
                          <span className="text-xs text-text-3">+{c.tags.length - 3}</span>
                        )}
                        {c.leadAmountCents != null && (
                          <span className="shrink-0 font-mono text-xs font-semibold text-text-2">
                            {formatMoneyCents(c.leadAmountCents, c.leadCurrency ?? "MXN")}
                          </span>
                        )}
                        {c.leadPriority && <PriorityBadge value={c.leadPriority} />}
                        {overdueMinutes(c, nowMs) !== null && (
                          <span
                            title="Un humano debe responder: el cliente sigue esperando"
                            className="inline-flex items-center gap-1 rounded-full border border-danger-soft bg-danger-tint px-2 py-0.5 text-xs font-medium text-danger-text"
                          >
                            <AlarmClock className="h-3 w-3" strokeWidth={1.7} />
                            {formatWaiting(overdueMinutes(c, nowMs) ?? 0)}
                          </span>
                        )}
                        {c.handoffAt && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-warning-soft bg-warning-tint px-2 py-0.5 text-xs text-warning-text">
                            <UserRound className="h-3 w-3" strokeWidth={1.7} />
                            Atención humana
                            {c.awaitingHuman && <AlertDot label="Espera a que una persona conteste" className="ml-0.5 h-2 w-2" />}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                  )}
                </li>
              );
            })}
            {data?.hasMore && (
              <li ref={sentinelRef} className="p-3 text-center text-xs text-text-3">
                {loadingMore ? "Cargando más…" : ""}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Estado de la IA y de los seguimientos de la conversación, a la vista en la lista (la misma regla del panel de
 * detalles): un punto verde si está activo, gris si está en pausa. Así se ve de un vistazo en cuáles contesta la IA.
 */
function AutomationChips({ c }: { c: ConversationDto }) {
  const a = conversationAutomation({
    aiEnabled: c.aiEnabled,
    handoffAt: c.handoffAt,
    followupsPausedAt: c.followupsPausedAt,
    channel: c.channel,
    nextBookingAt: c.nextBookingAt,
  });
  const chip = (on: boolean, label: string, title: string) => (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs font-medium",
        on ? "border-success-soft bg-success-tint text-success-text" : "border-border bg-secondary text-text-3"
      )}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", on ? "bg-success" : "bg-text-3")} />
      {label}
    </span>
  );
  return (
    <>
      {chip(a.ai, a.aiLabel, a.aiTitle)}
      {a.followups !== null && a.followupsLabel && a.followupsTitle && chip(a.followups, a.followupsLabel, a.followupsTitle)}
    </>
  );
}
