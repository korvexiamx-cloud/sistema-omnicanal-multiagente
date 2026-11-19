"use client";

import { cachedGet } from "@/lib/client-cache";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Ban, Merge, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ClipboardList,
  History,
  MessageSquareText,
  Search,
  Send,
  UserPlus,
} from "lucide-react";
import type { ContactDto } from "@/lib/types";
import { formatPhone } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { ChannelBadge } from "@/components/channel-badge";
import { CHANNEL_LABEL, CHANNEL_ORDER, type Channel } from "@/lib/channels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SOURCE_LABELS } from "@/server/contact-source";
import { priorityRank } from "@/server/leads/priority";
import { PriorityBadge } from "@/components/pipeline/priority-picker";
import { NewContactDialog } from "./new-contact-dialog";
import { MergeDialog } from "./merge-dialog";
import { StartConversation } from "./start-conversation";
import { ContactTasksDialog } from "@/components/tasks/contact-tasks-dialog";
import { ItemsHistoryDialog } from "@/components/leads/items-history-dialog";
import { StageBadge } from "@/components/stage-badge";
import { useCan } from "@/components/permissions-provider";
import { BlockDialog, unblockContact } from "./block-dialog";

export function ContactsClient() {
  const router = useRouter();
  const [contacts, setContacts] = useState<ContactDto[]>([]);
  const [query, setQuery] = useState("");
  // Eliminar un contacto: doble confirmación en la misma fila (paso 1 y 2), sin cuadros del navegador.
  const [confirmDel, setConfirmDel] = useState<{ id: string; step: 1 | 2 } | null>(null);
  const [stage, setStage] = useState("all");
  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [stages, setStages] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const [bloqueando, setBloqueando] = useState<ContactDto | null>(null);
  const canBlock = useCan("contacts_block");
  const canEdit = useCan("contacts_edit");
  const [editing, setEditing] = useState<ContactDto | null>(null);
  const [creando, setCreando] = useState(false);
  const [escribiendo, setEscribiendo] = useState<ContactDto | null>(null);
  const [verTareas, setVerTareas] = useState<ContactDto | null>(null);
  const [verHistorial, setVerHistorial] = useState<ContactDto | null>(null);
  const [fusionando, setFusionando] = useState<ContactDto | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Mismo rescate que en la Bandeja: lo tecleado antes de que hidrate el JS
  // se perdía en silencio. Ver conversation-list.tsx.
  useEffect(() => {
    const typed = inputRef.current?.value ?? "";
    if (typed) setQuery(typed);
  }, []);

  useEffect(() => {
    void (async () => {
      const res = await cachedGet("/api/pipeline/stages").catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { stages: { name: string }[] };
      setStages(data.stages.map((s) => s.name));
    })();
  }, []);

  const refetch = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (stage !== "all") params.set("stage", stage);
    if (channel !== "all") params.set("channel", channel);
    if (showArchived) params.set("archived", "true");
    if (onlyBlocked) params.set("blocked", "true");
    const res = await fetch(`/api/contacts?${params}`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { contacts: ContactDto[] };
    // A quién llamar primero: alta arriba, sin prioridad al final. El orden lo
    // decide esta lista, no el servidor, porque es una preferencia de trabajo y
    // no un dato del contacto.
    setContacts(
      [...data.contacts].sort(
        (a, b) => priorityRank(a.priority ?? null) - priorityRank(b.priority ?? null)
      )
    );
  }, [query, stage, channel, showArchived, onlyBlocked]);

  useEffect(() => {
    const t = setTimeout(() => void refetch(), 250);
    return () => clearTimeout(t);
  }, [refetch]);

  async function remove(c: ContactDto) {
    await fetch(`/api/contacts/${c.id}`, { method: "DELETE" }).catch(() => null);
    setConfirmDel(null);
    void refetch();
  }

  async function patch(id: string, body: Record<string, unknown>) {
    await fetch(`/api/contacts/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    void refetch();
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:gap-4 sm:px-6 sm:py-4 xl:flex-nowrap">
        <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap">
          <Button size="sm" onClick={() => setCreando(true)}>
            <UserPlus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
            Nuevo contacto
          </Button>
          {canEdit && <RefreshProfilesButton />}
          <a
            href="/api/export/contacts"
            className="text-xs font-medium text-text-2 underline-offset-2 hover:underline"
          >
            Exportar contactos (CSV)
          </a>
          <a
            href="/api/export/conversations"
            className="text-xs font-medium text-text-2 underline-offset-2 hover:underline"
          >
            Exportar conversaciones (CSV)
          </a>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3 xl:flex-nowrap">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-primary"
            />
            Ver archivados
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={onlyBlocked}
              onChange={(e) => setOnlyBlocked(e.target.checked)}
              className="accent-primary"
            />
            Bloqueados
          </label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as "all" | Channel)}
            aria-label="Filtrar por canal"
            className="h-9 rounded-md border border-input bg-card px-2 text-sm"
          >
            <option value="all">Todo canal</option>
            {CHANNEL_ORDER.map((ch) => (
              <option key={ch} value={ch}>
                {CHANNEL_LABEL[ch]}
              </option>
            ))}
          </select>
          {stages.length > 0 && (
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              aria-label="Filtrar por etapa del embudo"
              className="h-9 rounded-md border border-input bg-card px-2 text-sm"
            >
              <option value="all">Toda etapa</option>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              ref={inputRef}
              placeholder="Buscar por nombre o teléfono…"
              aria-label="Buscar contacto"
              defaultValue=""
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-8 sm:w-72"
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:px-6 sm:py-4">
        {contacts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            {query.trim() || stage !== "all" || channel !== "all" ? (
              <>
                <p className="text-sm font-medium">Sin resultados</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  Nadie coincide con
                  {query.trim() ? ` «${query.trim()}»` : ""}
                  {query.trim() && stage !== "all" ? " en" : ""}
                  {stage !== "all" ? ` la etapa «${stage}»` : ""}
                  {channel !== "all" ? ` en ${CHANNEL_LABEL[channel]}` : ""}.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">Sin contactos</p>
              </>
            )}
          </div>
        ) : (
          <ul className="space-y-2">
            {contacts.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-3 sm:flex-nowrap sm:gap-x-4 sm:px-4"
              >
                <ContactAvatar name={c.name} seed={c.id} photoUrl={c.photoUrl} />
                {/* El 60% mínimo es lo que empuja los botones a su propio
                    renglón en el teléfono en vez de exprimir el nombre. */}
                <div className="min-w-[60%] flex-1 sm:min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">
                      {c.name}
                    </span>
                    {c.priority && <PriorityBadge value={c.priority} />}
                    {c.stageName && <StageBadge name={c.stageName} />}
                    {c.archivedAt && (
                      <Badge variant="secondary">Archivado</Badge>
                    )}
                    {c.blocked && (
                      <Badge variant="destructive" title={`${c.blocked.reasonLabel}${c.blocked.byName ? ` · por ${c.blocked.byName}` : ""}`}>
                        Bloqueado
                      </Badge>
                    )}
                    {/* Solo la fuente que alguien capturó: presentar una
                        deducción como dato la volvería un número inventado en
                        cuanto se cuente por fuente. */}
                    {c.source?.source === "capturada" && (
                      <Badge variant="secondary">
                        {SOURCE_LABELS[c.source.value]}
                      </Badge>
                    )}
                  </div>
                  <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {c.channel && (
                      <span className="inline-flex items-center gap-1 font-medium text-foreground">
                        <ChannelBadge channel={c.channel} />
                        {CHANNEL_LABEL[c.channel]}
                      </span>
                    )}
                    {c.channel && <span aria-hidden="true">·</span>}
                    {c.externalId && c.channel && (
                      <span className="select-all font-mono">
                        {c.channel === "email" ? c.externalId : `ID ${CHANNEL_LABEL[c.channel]}: ${c.externalId}`}
                      </span>
                    )}
                    {c.externalId && c.phone ? <span aria-hidden="true">·</span> : null}
                    {c.phone || !c.externalId ? formatPhone(c.phone) : null}
                    {c.notes ? ` · ${c.notes.slice(0, 60)}` : ""}
                  </p>
                </div>
                {confirmDel?.id === c.id ? (
                  <div
                    role="alertdialog"
                    aria-label="Confirmar eliminación"
                    className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5 text-sm"
                  >
                    <span className="text-text-2">
                      {confirmDel.step === 1
                        ? `¿Eliminar a ${c.name ?? "este contacto"}? Se borran también sus conversaciones y su lead.`
                        : "Última confirmación: es DEFINITIVO y no se puede deshacer."}
                    </span>
                    <Button
                      variant="destructive"
                      size="sm"
                      autoFocus
                      onClick={() => (confirmDel.step === 1 ? setConfirmDel({ id: c.id, step: 2 }) : void remove(c))}
                    >
                      {confirmDel.step === 1 ? "Sí, eliminar" : "Eliminar definitivamente"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDel(null)}>
                      Cancelar
                    </Button>
                  </div>
                ) : (
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing(c)}
                  >
                    Editar
                  </Button>
                  {/* A quien nunca escribió hay que abrirle la conversación con
                      una plantilla: es regla de Meta, no del CRM. */}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Escribir primero"
                    title="Escribir primero (con plantilla)"
                    onClick={() => setEscribiendo(c)}
                  >
                    <Send className="h-4 w-4" />
                  </Button>
                  <Link href={`/comunicacion/bandeja?contact=${c.id}`}>
                    <Button variant="ghost" size="icon" aria-label="Abrir conversación">
                      <MessageSquareText className="h-4 w-4" />
                    </Button>
                  </Link>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Ver tareas"
                    title="Tareas de este contacto"
                    onClick={() => setVerTareas(c)}
                  >
                    <ClipboardList className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Ver historial de servicios"
                    title="Historial de servicios y cobros"
                    onClick={() => setVerHistorial(c)}
                  >
                    <History className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={c.archivedAt ? "Desarchivar" : "Archivar"}
                    onClick={() => void patch(c.id, { archived: !c.archivedAt })}
                  >
                    {c.archivedAt ? (
                      <ArchiveRestore className="h-4 w-4" />
                    ) : (
                      <Archive className="h-4 w-4" />
                    )}
                  </Button>
                  {canBlock && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={c.blocked ? "Desbloquear" : "Bloquear"}
                      title={c.blocked ? `Desbloquear (${c.blocked.reasonLabel})` : "Bloquear (solo dentro del CRM)"}
                      onClick={() => {
                        if (!c.blocked) return setBloqueando(c);
                        void unblockContact(c.id).then(() => void refetch());
                      }}
                    >
                      {c.blocked ? <ShieldCheck className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Fusionar con otro contacto"
                    title="Fusionar con otro contacto (duplicado)"
                    onClick={() => setFusionando(c)}
                  >
                    <Merge className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Eliminar contacto"
                    title="Eliminar contacto"
                    onClick={() => setConfirmDel({ id: c.id, step: 1 })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {bloqueando && (
        <BlockDialog
          contactId={bloqueando.id}
          contactName={bloqueando.name ?? "este contacto"}
          onClose={() => setBloqueando(null)}
          onDone={() => {
            setBloqueando(null);
            void refetch();
          }}
        />
      )}

      {fusionando && (
        <MergeDialog
          duplicate={fusionando}
          onClose={() => setFusionando(null)}
          onMerged={() => {
            setFusionando(null);
            void refetch();
          }}
        />
      )}

      {editing && (
        <EditDialog
          contact={editing}
          onClose={() => setEditing(null)}
          onSave={async (patchBody) => {
            await patch(editing.id, patchBody);
            setEditing(null);
          }}
        />
      )}

      {escribiendo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Escribir primero"
        >
          <div className="w-full max-w-md rounded-lg border bg-card p-4 shadow-pop">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h3 className="font-semibold">
                Escribir a {escribiendo.name}
              </h3>
              <Button variant="ghost" size="sm" onClick={() => setEscribiendo(null)}>
                Cerrar
              </Button>
            </div>
            <StartConversation
              contactId={escribiendo.id}
              onStarted={() => {
                const contactId = escribiendo.id;
                setEscribiendo(null);
                // La Bandeja resuelve por CONTACTO (`?contact=`), no por
                // conversación: con `?conversation=` no seleccionaría nada.
                router.push(`/comunicacion/bandeja?contact=${contactId}`);
              }}
            />
          </div>
        </div>
      )}

      {verTareas && (
        <ContactTasksDialog
          contactId={verTareas.id}
          contactName={verTareas.name}
          onClose={() => setVerTareas(null)}
        />
      )}

      {verHistorial && (
        <ItemsHistoryDialog
          contactId={verHistorial.id}
          contactName={verHistorial.name}
          onClose={() => setVerHistorial(null)}
        />
      )}

      {creando && (
        <NewContactDialog
          onClose={() => setCreando(false)}
          onCreated={() => {
            setCreando(false);
            void refetch();
          }}
          onOpenExisting={(contactId) => {
            setCreando(false);
            router.push(`/comunicacion/bandeja?contact=${contactId}`);
          }}
        />
      )}
    </div>
  );
}

function EditDialog({
  contact,
  onClose,
  onSave,
}: {
  contact: ContactDto;
  onClose: () => void;
  onSave: (patch: { name: string; notes: string }) => Promise<void>;
}) {
  const [name, setName] = useState(contact.name);
  const [notes, setNotes] = useState(contact.notes ?? "");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-semibold">Editar contacto</h3>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-name">
              Nombre
            </label>
            <Input
              id="edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-notes">
              Notas
            </label>
            <Textarea
              id="edit-notes"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={!name.trim()}
            onClick={() => void onSave({ name: name.trim(), notes })}
          >
            Guardar
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * «Actualizar nombres y fotos»: pide a Meta, de a poco, el nombre real y la foto de quien quedó como «Contacto de
 * Messenger» o sin foto. WhatsApp no entrega la foto (solo se sube a mano) y Meta puede negarla sin acceso avanzado:
 * se dice el motivo en vez de fallar en silencio.
 */
function RefreshProfilesButton() {
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch("/api/contacts/refresh-profiles")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { pending?: number } | null) => alive && setPending(d?.pending ?? null))
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, []);

  async function run() {
    setBusy(true);
    setMsg(null);
    let updated = 0;
    let failed = 0;
    let reason: string | null = null;
    let remaining = pending ?? 0;
    try {
      // Hasta 6 vueltas de 15 contactos por clic.
      for (let i = 0; i < 6; i++) {
        const res = await fetch("/api/contacts/refresh-profiles", { method: "POST" });
        if (!res.ok) throw new Error("fallo");
        const d = (await res.json()) as { checked: number; updated: number; failed: number; remaining: number; reason: string | null };
        updated += d.updated;
        failed += d.failed;
        reason = reason ?? d.reason;
        remaining = d.remaining;
        if (d.checked === 0 || d.remaining === 0) break;
      }
      setPending(remaining);
      setMsg(
        updated === 0 && failed === 0
          ? "No hay a quién actualizar."
          : `Se actualizaron ${updated}${failed > 0 ? ` y ${failed} no se pudieron${reason ? ` — ${reason}` : ""}` : ""}.`
      );
      if (updated > 0) window.location.reload();
    } catch {
      setMsg("No se pudo actualizar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  if (pending === 0 && !msg) return null;
  return (
    <span className="flex items-center gap-2">
      <Button size="sm" variant="outline" onClick={() => void run()} disabled={busy}>
        <RefreshCw className={`mr-1.5 h-4 w-4 ${busy ? "animate-spin" : ""}`} strokeWidth={1.8} />
        {busy ? "Actualizando…" : `Actualizar nombres y fotos${pending ? ` (${pending})` : ""}`}
      </Button>
      {msg && (
        <span role="status" className="max-w-xs text-xs text-text-3">
          {msg}
        </span>
      )}
    </span>
  );
}
