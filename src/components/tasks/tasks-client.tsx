"use client";

import { cachedGet } from "@/lib/client-cache";
import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardList } from "lucide-react";
import { useCan } from "@/components/permissions-provider";
import { TASK_STATUS_LABEL, TASK_STATUSES, isOpenTask, type TaskDto, type TaskStatus } from "@/lib/tasks";
import type { ContactDto } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { TaskCard } from "./task-card";
import { TaskDialog } from "./task-dialog";
import { confirmDialog } from "@/components/ui/confirm-dialog";

export function TasksClient() {
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  // Evita el parpadeo "Sin tareas" → tablero mientras llega la primera respuesta.
  const [loaded, setLoaded] = useState(false);
  // Descarta respuestas viejas: un refetch lento no debe pisar a uno más reciente.
  const requestSeq = useRef(0);
  const [contacts, setContacts] = useState<ContactDto[]>([]);
  const canEdit = useCan("tasks");
  const [contactFilter, setContactFilter] = useState("all");
  /** «Todas» o «Mis tareas» (025). */
  const [view, setView] = useState<"all" | "mine">("all");
  const [meId, setMeId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TaskDto | null>(null);

  const refetch = useCallback(async () => {
    const params = new URLSearchParams();
    if (contactFilter !== "all") params.set("contactId", contactFilter);
    const seq = ++requestSeq.current;
    const res = await fetch(`/api/tasks?${params}`).catch(() => null);
    if (!res?.ok) {
      if (seq === requestSeq.current) setLoaded(true);
      return;
    }
    const data = (await res.json()) as { tasks: TaskDto[] };
    if (seq !== requestSeq.current) return;
    setTasks(data.tasks);
    setLoaded(true);
  }, [contactFilter]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  useEffect(() => {
    void (async () => {
      const res = await cachedGet("/api/settings/team").catch(() => null);
      if (res?.ok) setMeId(((await res.json()) as { me?: string }).me ?? null);
    })();
  }, []);

  // Otras partes de la app (Bandeja) crean tareas: la lista se refresca sola.
  useEffect(() => {
    const on = () => void refetch();
    window.addEventListener("tasks:changed", on);
    return () => window.removeEventListener("tasks:changed", on);
  }, [refetch]);

  useEffect(() => {
    void (async () => {
      const res = await cachedGet("/api/contacts").catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { contacts: ContactDto[] };
      setContacts(data.contacts);
    })();
  }, []);

  async function changeStatus(task: TaskDto, status: TaskStatus) {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status } : t)));
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }).catch(() => null);
    // Éxito: el estado optimista ya es la verdad, no se recarga (evita que las
    // tarjetas se reacomoden). Fallo: se resincroniza con el servidor.
    if (!res?.ok) void refetch();
  }

  async function remove(task: TaskDto) {
    if (!await confirmDialog(`¿Eliminar la tarea «${task.title}»? No se puede deshacer.`)) return;
    await fetch(`/api/tasks/${task.id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  const visibleTasks = view === "mine" && meId ? tasks.filter((t) => t.assignedToUserId === meId) : tasks;
  const columns: { status: TaskStatus; items: TaskDto[] }[] = TASK_STATUSES.map((status) => ({
    status,
    items: visibleTasks.filter((t) => t.status === status),
  }));
  // Alerta de vencidas: tareas abiertas con fecha límite ya pasada (del filtro actual).
  const overdue = visibleTasks.filter((t) => isOpenTask(t.status) && t.dueDate && new Date(t.dueDate) < new Date()).length;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <ClipboardList className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Nueva tarea
            </Button>
          )}
          <div role="group" aria-label="Qué tareas ver" className="flex overflow-hidden rounded-md border text-sm">
            {(
              [
                ["all", "Todas"],
                ["mine", "Mis tareas"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={view === v ? "bg-brand px-3 py-1 font-semibold text-brand-fg" : "px-3 py-1 text-text-2 hover:bg-accent"}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <Select
            aria-label="Filtrar por contacto"
            value={contactFilter}
            onChange={(e) => setContactFilter(e.target.value)}
            className="w-full sm:w-64"
            disabled={contacts.length === 0}
          >
            <option value="all">Todos los contactos</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
      </header>

      {overdue > 0 && (
        <p role="alert" className="border-b bg-destructive/5 px-4 py-2 text-sm font-medium text-destructive sm:px-6">
          {view === "mine" ? "Tienes" : "Hay"} {overdue} {overdue === 1 ? "tarea vencida" : "tareas vencidas"}.
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:overflow-x-auto sm:overflow-y-hidden sm:px-6 sm:py-4 [overscroll-behavior:contain]">
        {!loaded ? null : visibleTasks.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium">Sin tareas</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:h-full sm:min-w-[960px] sm:grid-cols-4">
            {columns.map((col) => (
              <div key={col.status} className="flex flex-col gap-2 rounded-lg bg-subtle p-2 sm:h-full sm:overflow-y-auto [overscroll-behavior:contain]">
                <div className="flex items-center justify-between px-1 py-1">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-text-2">
                    {TASK_STATUS_LABEL[col.status]}
                  </h3>
                  <span className="text-xs text-muted-foreground">{col.items.length}</span>
                </div>
                {col.items.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    onStatusChange={(status) => void changeStatus(t, status)}
                    onEdit={() => setEditing(t)}
                    onDelete={() => void remove(t)}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {creating && (
        <TaskDialog
          contacts={contacts.map((c) => ({ id: c.id, name: c.name }))}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            void refetch();
          }}
        />
      )}

      {editing && (
        <TaskDialog
          task={editing}
          contacts={contacts.map((c) => ({ id: c.id, name: c.name }))}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void refetch();
          }}
        />
      )}
    </div>
  );
}
