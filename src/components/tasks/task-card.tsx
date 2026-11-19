"use client";

import { CalendarDays, Pencil, Trash2, User } from "lucide-react";
import Link from "next/link";
import { TASK_STATUS_SINGULAR, TASK_STATUSES, isOpenTask, type TaskDto, type TaskStatus } from "@/lib/tasks";
import { PRIORITY_LABEL } from "@/lib/tickets";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

/** Tarjeta de una tarea: cambio de estado con un selector (sin drag-and-drop, a propósito). */
export function TaskCard({
  task,
  showContact = true,
  onStatusChange,
  onEdit,
  onDelete,
}: {
  task: TaskDto;
  showContact?: boolean;
  onStatusChange: (status: TaskStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const overdue = isOpenTask(task.status) && task.dueDate && new Date(task.dueDate) < new Date();

  return (
    <div className="rounded-lg border bg-card p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium leading-snug">{task.title}</p>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Editar tarea" onClick={onEdit}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Eliminar tarea" onClick={onDelete}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {task.description && (
        <p className="mt-1 text-xs text-muted-foreground">{task.description}</p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {task.priority !== "media" && (
          <span className={task.priority === "urgente" || task.priority === "alta" ? "font-semibold text-destructive" : ""}>
            {PRIORITY_LABEL[task.priority]}
          </span>
        )}
        {task.ticketNumber != null && (
          <Link href="/comercial/tickets" className="font-medium text-brand-text hover:underline">
            Ticket #{task.ticketNumber}
          </Link>
        )}
        {showContact && task.contactId && (
          <Link
            href={`/comunicacion/bandeja?contact=${task.contactId}`}
            className="font-medium text-foreground hover:underline"
          >
            {task.contactName}
          </Link>
        )}
        {task.dueDate && (
          <span
            className={`inline-flex items-center gap-1 ${overdue ? "font-medium text-destructive" : ""}`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            {new Date(task.dueDate).toLocaleDateString("es-MX", {
              day: "2-digit",
              month: "short",
            })}
          </span>
        )}
        {task.assignedToName && (
          <span className="inline-flex items-center gap-1">
            <User className="h-3.5 w-3.5" />
            {task.assignedToName}
          </span>
        )}
      </div>

      <Select
        className="mt-2 h-8 text-xs"
        aria-label="Estado de la tarea"
        value={task.status}
        onChange={(e) => onStatusChange(e.target.value as TaskStatus)}
      >
        {TASK_STATUSES.map((s) => (
          <option key={s} value={s}>
            {TASK_STATUS_SINGULAR[s]}
          </option>
        ))}
      </Select>
    </div>
  );
}
