"use client";

import { useCallback, useEffect, useState } from "react";
import { LifeBuoy, Plus } from "lucide-react";
import { TASK_STATUS_LABEL, type TaskDto } from "@/lib/tasks";
import { Button } from "@/components/ui/button";
import { useCan } from "@/components/permissions-provider";
import { TicketDialog } from "@/components/tickets/ticket-dialog";
import { ContactTasksDialog } from "./contact-tasks-dialog";
import { TaskDialog } from "./task-dialog";

/** Sección "Tareas" del panel de Detalles de una conversación: abiertas + alta rápida. */
export function ConversationTasks({
  contactId,
  contactName,
  conversationId,
}: {
  contactId: string;
  contactName: string;
  /** Con la conversación, el panel también ofrece «Nuevo ticket» ligado a ella. */
  conversationId?: string;
}) {
  const canTickets = useCan("tickets");
  const [ticketOpen, setTicketOpen] = useState(false);
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState(false);

  const refetch = useCallback(async () => {
    const res = await fetch(`/api/tasks?contactId=${contactId}`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { tasks: TaskDto[] };
    setTasks(data.tasks);
  }, [contactId]);

  useEffect(() => {
    setTasks([]);
    void refetch();
  }, [refetch]);

  useEffect(() => {
    const onChanged = () => void refetch();
    window.addEventListener("tasks:changed", onChanged);
    return () => window.removeEventListener("tasks:changed", onChanged);
  }, [refetch]);

  const open = tasks.filter((t) => t.status !== "realizada");

  return (
    <section className="border-b p-4">
      <div className="mb-2 flex items-center justify-between">
        <p className="kicker">Tareas{open.length > 0 ? ` · ${open.length}` : ""}</p>
        <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>
          <Plus className="mr-1 h-3.5 w-3.5" strokeWidth={1.8} />
          Nueva tarea
        </Button>
      </div>
      {conversationId && canTickets && (
        <div className="mb-2 flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => setTicketOpen(true)}>
            <LifeBuoy className="mr-1 h-3.5 w-3.5" strokeWidth={1.8} />
            Nuevo ticket
          </Button>
        </div>
      )}
      {open.length === 0 ? (
        <p className="text-xs text-text-3">Sin tareas pendientes.</p>
      ) : (
        <ul className="space-y-1.5">
          {open.slice(0, 3).map((t) => (
            <li key={t.id} className="rounded-md border px-2.5 py-1.5 text-sm">
              <p className="leading-snug">{t.title}</p>
              <p className="text-xs text-text-3">
                {TASK_STATUS_LABEL[t.status]}
                {t.dueDate ? ` · vence ${new Date(t.dueDate).toLocaleDateString("es-MX")}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {tasks.length > 0 && (
        <button
          type="button"
          className="mt-2 text-xs text-primary hover:underline"
          onClick={() => setViewing(true)}
        >
          Ver todas ({tasks.length})
        </button>
      )}

      {ticketOpen && conversationId && (
        <TicketDialog
          conversationId={conversationId}
          contactName={contactName}
          onClose={() => setTicketOpen(false)}
          onCreated={() => setTicketOpen(false)}
        />
      )}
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
      {viewing && (
        <ContactTasksDialog
          contactId={contactId}
          contactName={contactName}
          onClose={() => {
            setViewing(false);
            void refetch();
          }}
        />
      )}
    </section>
  );
}
