"use client";

import { cachedGet } from "@/lib/client-cache";
import { useEffect, useState } from "react";
import type { TaskDto } from "@/lib/tasks";
import { PRIORITIES, PRIORITY_LABEL, type Priority } from "@/lib/tickets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";

type Member = { userId: string; name: string };

/**
 * Alta o edición de una tarea. `contactId` fijo = se abrió desde la ficha de
 * un contacto (no hay que elegirlo); `contactId` ausente = se abrió desde
 * /tasks y hay que elegir a quién le pertenece.
 */
export function TaskDialog({
  contactId,
  conversationId,
  contacts,
  task,
  onClose,
  onSaved,
}: {
  contactId?: string;
  /** Desde la Bandeja: la tarea queda ligada a esta conversación. */
  conversationId?: string;
  contacts?: { id: string; name: string }[];
  task?: TaskDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Vacío = tarea interna sin contacto (025).
  const [selectedContactId, setSelectedContactId] = useState(task ? (task.contactId ?? "") : (contactId ?? ""));
  const [priority, setPriority] = useState<Priority>(task?.priority ?? "media");
  const [ticketId, setTicketId] = useState(task?.ticketId ?? "");
  const [tickets, setTickets] = useState<{ id: string; number: number; title: string }[]>([]);
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [dueDate, setDueDate] = useState(
    task?.dueDate ? task.dueDate.slice(0, 10) : ""
  );
  const [assignedToUserId, setAssignedToUserId] = useState(
    task?.assignedToUserId ?? ""
  );
  const [members, setMembers] = useState<Member[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await cachedGet("/api/settings/team").catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as {
        members: { userId: string; name: string }[];
      };
      setMembers(data.members);
    })();
    // Tickets abiertos para ligar (si el rol los ve; si no, la lista queda vacía).
    void (async () => {
      const res = await fetch("/api/tickets").catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { tickets: { id: string; number: number; title: string; status: string }[] };
      setTickets(data.tickets.filter((t) => t.status === "abierto" || t.status === "en_proceso" || t.id === task?.ticketId));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    const dueIso = dueDate ? new Date(`${dueDate}T00:00:00`).toISOString() : null;
    try {
      const res = task
        ? await fetch(`/api/tasks/${task.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: title.trim(),
              description: description.trim() || null,
              dueDate: dueIso,
              priority,
              ticketId: ticketId || null,
              assignedToUserId: assignedToUserId || null,
            }),
          })
        : await fetch("/api/tasks", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              contactId: selectedContactId || null,
              conversationId: conversationId ?? null,
              priority,
              ticketId: ticketId || null,
              title: title.trim(),
              description: description.trim() || undefined,
              dueDate: dueIso,
              assignedToUserId: assignedToUserId || null,
            }),
          });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? "No se pudo guardar la tarea");
        return;
      }
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={task ? "Editar tarea" : "Nueva tarea"}
    >
      <div
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-semibold">{task ? "Editar tarea" : "Nueva tarea"}</h3>
        <div className="space-y-3">
          {!contactId && contacts && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="task-contact">
                Contacto
              </label>
              <Select
                id="task-contact"
                value={selectedContactId}
                onChange={(e) => setSelectedContactId(e.target.value)}
              >
                <option value="">Sin contacto (tarea interna)</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="task-priority">
                Prioridad
              </label>
              <Select id="task-priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </Select>
            </div>
            {tickets.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium" htmlFor="task-ticket">
                  Ticket (opcional)
                </label>
                <Select id="task-ticket" value={ticketId} onChange={(e) => setTicketId(e.target.value)}>
                  <option value="">Sin ticket</option>
                  {tickets.map((t) => (
                    <option key={t.id} value={t.id}>
                      #{t.number} {t.title.slice(0, 40)}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="task-title">
              Título
            </label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Llamar para confirmar cotización"
              maxLength={200}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="task-desc">
              Descripción (opcional)
            </label>
            <Textarea
              id="task-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="task-due">
                Fecha límite (opcional)
              </label>
              <Input
                id="task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="task-assignee">
                Asignada a
              </label>
              <Select
                id="task-assignee"
                value={assignedToUserId}
                onChange={(e) => setAssignedToUserId(e.target.value)}
              >
                <option value="">Sin asignar</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!title.trim() || saving} onClick={() => void save()}>
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
