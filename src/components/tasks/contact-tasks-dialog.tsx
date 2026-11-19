"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import type { TaskDto, TaskStatus } from "@/lib/tasks";
import { Button } from "@/components/ui/button";
import { TaskCard } from "./task-card";
import { TaskDialog } from "./task-dialog";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/** Tareas de UN contacto, abierto desde su fila en /contacts. */
export function ContactTasksDialog({
  contactId,
  contactName,
  onClose,
}: {
  contactId: string;
  contactName: string;
  onClose: () => void;
}) {
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TaskDto | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch(`/api/tasks?contactId=${contactId}`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { tasks: TaskDto[] };
    setTasks(data.tasks);
  }, [contactId]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function changeStatus(task: TaskDto, status: TaskStatus) {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status } : t)));
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }).catch(() => null);
    void refetch();
  }

  async function remove(task: TaskDto) {
    if (!await confirmDialog(`¿Eliminar la tarea «${task.title}»? No se puede deshacer.`)) return;
    await fetch(`/api/tasks/${task.id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Tareas de ${contactName}`}
    >
      <div
        className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="font-semibold">Tareas de {contactName}</h3>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Nueva
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        </div>

        {tasks.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Sin tareas para este contacto todavía.
          </p>
        ) : (
          <div className="space-y-2">
            {tasks.map((t) => (
              <TaskCard
                key={t.id}
                task={t}
                showContact={false}
                onStatusChange={(status) => void changeStatus(t, status)}
                onEdit={() => setEditing(t)}
                onDelete={() => void remove(t)}
              />
            ))}
          </div>
        )}
      </div>

      {creating && (
        <TaskDialog
          contactId={contactId}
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
          contactId={contactId}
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
