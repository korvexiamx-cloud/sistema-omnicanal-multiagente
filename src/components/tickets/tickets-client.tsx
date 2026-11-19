"use client";

import { cachedGet } from "@/lib/client-cache";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LifeBuoy, Plus, X } from "lucide-react";
import { useCan } from "@/components/permissions-provider";
import { useEvents } from "@/components/use-events";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  PRIORITIES,
  PRIORITY_LABEL,
  TICKET_STATUSES,
  TICKET_STATUS_LABEL,
  describeTicketEvent,
  type Priority,
  type TicketCommentDto,
  type TicketDto,
  type TicketEventDto,
  type TicketStatus,
} from "@/lib/tickets";
import { cn } from "@/lib/utils";
import { TicketDialog } from "./ticket-dialog";

type Member = { userId: string; name: string };
type Detail = { ticket: TicketDto; comments: TicketCommentDto[]; events: TicketEventDto[] };

const PRIORITY_TONE: Record<Priority, string> = {
  baja: "bg-muted text-muted-foreground",
  media: "bg-brand-tint text-brand-text",
  alta: "bg-warning-tint text-warning-text",
  urgente: "bg-destructive/10 text-destructive",
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Tickets de soporte del equipo y del agente de IA: filtros por estado,
 * prioridad y responsable, búsqueda, detalle con comentarios internos e
 * historial. Todo se vuelve a comprobar en el servidor («Manejar tickets»).
 */
export function TicketsClient() {
  const canManage = useCan("tickets");
  const canAi = useCan("agent_catalog");
  const [tickets, setTickets] = useState<TicketDto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState("all");
  const [priority, setPriority] = useState("all");
  const [assignee, setAssignee] = useState("all");
  const [q, setQ] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [creating, setCreating] = useState(false);
  // /tickets?ticket=<id> abre el detalle (enlace desde una tarjeta del chat de equipo).
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get("ticket"));
  const [aiTickets, setAiTickets] = useState<boolean | null>(null);
  const seq = useRef(0);

  const refetch = useCallback(async () => {
    const params = new URLSearchParams();
    if (status !== "all") params.set("status", status);
    if (priority !== "all") params.set("priority", priority);
    if (assignee !== "all") params.set("assignee", assignee);
    if (q.trim()) params.set("q", q.trim());
    const mine = ++seq.current;
    const res = await fetch(`/api/tickets?${params}`).catch(() => null);
    if (mine !== seq.current) return;
    if (res?.ok) setTickets(((await res.json()) as { tickets: TicketDto[] }).tickets);
    setLoaded(true);
  }, [status, priority, assignee, q]);

  useEffect(() => {
    const t = setTimeout(() => void refetch(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [refetch, q]);

  useEffect(() => {
    void (async () => {
      const [team, st] = await Promise.all([
        cachedGet("/api/settings/team").then((r) => (r.ok ? r.json() : null)),
        fetch("/api/tickets/settings").then((r) => (r.ok ? r.json() : null)),
      ]).catch(() => [null, null]);
      if (team) setMembers(team.members);
      if (st) setAiTickets(st.aiTicketsEnabled);
    })();
  }, []);

  useEvents({ onTicketUpdated: () => void refetch(), onReconnect: () => void refetch() });

  async function toggleAi(next: boolean) {
    setAiTickets(next);
    const res = await fetch("/api/tickets/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ aiTicketsEnabled: next }),
    }).catch(() => null);
    if (!res?.ok) setAiTickets(!next);
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Nuevo ticket
            </Button>
          )}
          {aiTickets !== null && canAi && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={aiTickets} onChange={(e) => void toggleAi(e.target.checked)} />
              El agente de IA registra tickets
            </label>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Input aria-label="Buscar tickets" placeholder="Buscar por título, cliente o #" value={q} onChange={(e) => setQ(e.target.value)} className="w-full sm:w-56" />
          <Select aria-label="Filtrar por estado" value={status} onChange={(e) => setStatus(e.target.value)} className="w-full sm:w-36">
            <option value="all">Todos</option>
            {TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>{TICKET_STATUS_LABEL[s]}</option>
            ))}
          </Select>
          <Select aria-label="Filtrar por prioridad" value={priority} onChange={(e) => setPriority(e.target.value)} className="w-full sm:w-36">
            <option value="all">Toda prioridad</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
            ))}
          </Select>
          <Select aria-label="Filtrar por responsable" value={assignee} onChange={(e) => setAssignee(e.target.value)} className="w-full sm:w-44">
            <option value="all">Todo el equipo</option>
            <option value="me">Míos</option>
            <option value="none">Sin asignar</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>{m.name}</option>
            ))}
          </Select>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {!loaded ? null : tickets.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <LifeBuoy className="h-6 w-6 text-muted-foreground" />
            <p className="text-sm font-medium">Sin tickets</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Registra un ticket para dar seguimiento a un problema, queja o solicitud. También puedes crearlo desde una conversación de la Bandeja.
            </p>
          </div>
        ) : (
          <ul className="space-y-2" aria-label="Lista de tickets">
            {tickets.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(t.id)}
                  className={cn("w-full rounded-lg border bg-card p-3 text-left shadow-sm transition-colors hover:bg-accent", openId === t.id && "border-brand")}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-xs font-semibold text-muted-foreground">#{t.number}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", PRIORITY_TONE[t.priority])}>{PRIORITY_LABEL[t.priority]}</span>
                    <Badge variant="secondary">{TICKET_STATUS_LABEL[t.status]}</Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {t.contactName && <span>{t.contactName}</span>}
                    <span>{t.assignedToName ? `Responsable: ${t.assignedToName}` : "Sin asignar"}</span>
                    {t.source === "ai" && <span>Registrado por el agente de IA</span>}
                    <span>{fmt(t.createdAt)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {creating && (
        <TicketDialog
          onClose={() => setCreating(false)}
          onCreated={(t) => {
            setCreating(false);
            setOpenId(t.id);
            void refetch();
          }}
        />
      )}
      {openId && <TicketDetail id={openId} members={members} canManage={canManage} onClose={() => setOpenId(null)} onChanged={() => void refetch()} />}
    </div>
  );
}

function TicketDetail({
  id,
  members,
  canManage,
  onClose,
  onChanged,
}: {
  id: string;
  members: Member[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [comment, setComment] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/tickets/${id}`).catch(() => null);
    if (res?.ok) setDetail((await res.json()) as Detail);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);
  useEvents({ onTicketUpdated: (d) => d.ticketId === id && void load() });

  async function patch(body: Record<string, unknown>) {
    setMsg(null);
    const res = await fetch(`/api/tickets/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      return setMsg(b?.error?.message ?? "No se pudo guardar");
    }
    await load();
    onChanged();
  }

  async function addComment() {
    if (!comment.trim()) return;
    const res = await fetch(`/api/tickets/${id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: comment }) }).catch(() => null);
    if (res?.ok) {
      setComment("");
      await load();
    }
  }

  const t = detail?.ticket;
  return (
    <aside role="dialog" aria-label="Detalle del ticket" className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l bg-card shadow-xl">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h3 className="font-semibold">{t ? `Ticket #${t.number}` : "Ticket"}</h3>
        <button type="button" aria-label="Cerrar el detalle" onClick={onClose} className="rounded p-1 hover:bg-accent">
          <X className="h-4 w-4" />
        </button>
      </div>
      {!t ? (
        <p className="p-4 text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <div>
            <p className="text-base font-semibold">{t.title}</p>
            {t.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{t.description}</p>}
            <p className="mt-2 text-xs text-muted-foreground">
              {t.contactName ? `${t.contactName} · ` : ""}
              {t.source === "ai" ? "Registrado por el agente de IA" : t.createdByName ? `Creado por ${t.createdByName}` : "Creado"} · {fmt(t.createdAt)}
            </p>
            {t.conversationId && (
              <Link href={`/comunicacion/bandeja?conversation=${t.conversationId}`} className="mt-1 inline-block text-xs text-brand-text hover:underline">
                Abrir la conversación
              </Link>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="td-st">Estado</label>
              <Select id="td-st" disabled={!canManage} value={t.status} onChange={(e) => void patch({ status: e.target.value as TicketStatus })}>
                {TICKET_STATUSES.map((s) => (
                  <option key={s} value={s}>{TICKET_STATUS_LABEL[s]}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="td-pr">Prioridad</label>
              <Select id="td-pr" disabled={!canManage} value={t.priority} onChange={(e) => void patch({ priority: e.target.value })}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="td-as">Responsable</label>
              <Select id="td-as" disabled={!canManage} value={t.assignedToUserId ?? ""} onChange={(e) => void patch({ assignedToUserId: e.target.value || null })}>
                <option value="">Sin asignar</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>{m.name}</option>
                ))}
              </Select>
            </div>
          </div>
          {msg && <p role="alert" className="text-xs text-destructive">{msg}</p>}

          <section aria-label="Comentarios internos" className="space-y-2">
            <h4 className="text-sm font-semibold uppercase">Comentarios internos</h4>
            {detail.comments.length === 0 && <p className="text-xs text-muted-foreground">Aún no hay comentarios. Solo el equipo los ve.</p>}
            <ul className="space-y-2">
              {detail.comments.map((c) => (
                <li key={c.id} className="rounded-md bg-muted/50 p-2 text-sm">
                  <p className="whitespace-pre-wrap">{c.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{c.authorName ?? "—"} · {fmt(c.createdAt)}</p>
                </li>
              ))}
            </ul>
            {canManage && (
              <div className="space-y-2">
                <Textarea aria-label="Nuevo comentario" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Escribe un comentario interno" />
                <Button size="sm" disabled={!comment.trim()} onClick={() => void addComment()}>Comentar</Button>
              </div>
            )}
          </section>

          <section aria-label="Historial de cambios" className="space-y-1">
            <h4 className="text-sm font-semibold uppercase">Historial</h4>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {[...detail.events].reverse().map((e) => (
                <li key={e.id}>
                  {fmt(e.createdAt)} · {e.actorName ?? (t.source === "ai" && e.kind === "created" ? "Agente de IA" : "Sistema")} — {describeTicketEvent(e)}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </aside>
  );
}
