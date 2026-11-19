"use client";

import { memo, useCallback, useEffect, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useCan } from "@/components/permissions-provider";
import { ContactAvatar } from "@/components/avatar";
import { applyTagMove, NO_TAG_COLUMN, type TagBoardData } from "@/lib/tag-board";
import { tagStyle } from "@/lib/tags";
import { cn } from "@/lib/utils";

type BoardContact = TagBoardData["contacts"][string];

/**
 * Tablero de etiquetas: una columna por etiqueta y una «Sin etiqueta». Arrastrar un contacto de una columna a otra le
 * quita la etiqueta de origen y le pone la de destino (sus demás etiquetas no se tocan). Usa el mismo dnd que el
 * Pipeline.
 */
export function TagBoard() {
  const canEdit = useCan("contacts_edit");
  const [data, setData] = useState<TagBoardData | null>(null);
  const [columns, setColumns] = useState<Record<string, string[]>>({});
  const [active, setActive] = useState<{ contact: BoardContact; from: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const refetch = useCallback(async () => {
    const res = await fetch("/api/tags/board").catch(() => null);
    if (!res?.ok) return;
    const d = (await res.json()) as TagBoardData;
    setData(d);
    setColumns(d.columns);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  function onDragStart(e: DragStartEvent) {
    const [contactId, from] = String(e.active.id).split("|");
    const contact = contactId ? data?.contacts[contactId] : undefined;
    if (contact && from) setActive({ contact, from });
  }

  async function onDragEnd(e: DragEndEvent) {
    setActive(null);
    if (!canEdit || !e.over) return;
    const [contactId, from] = String(e.active.id).split("|");
    const to = String(e.over.id);
    if (!contactId || !from || from === to) return;
    // «Sin etiqueta» → «Sin etiqueta» no existe; y de ahí a una etiqueta solo agrega.
    setError(null);
    setColumns((prev) => applyTagMove(prev, contactId, from, to));
    const res = await fetch("/api/tags/board/move", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contactId,
        fromTagId: from === NO_TAG_COLUMN ? null : from,
        toTagId: to === NO_TAG_COLUMN ? null : to,
      }),
    }).catch(() => null);
    if (!res?.ok) setError("No se pudo mover el contacto");
    // Se relee siempre: el contacto puede tener más etiquetas y «Sin etiqueta» depende de ellas.
    void refetch();
  }

  if (!data) return <p className="p-6 text-center text-xs text-text-3">Cargando…</p>;

  const cols = [
    ...data.tags.map((t) => ({ id: t.id, title: t.name, color: tagStyle(t.color).dot, total: t.contactCount })),
    { id: NO_TAG_COLUMN, title: "Sin etiqueta", color: "#9ca3af", total: data.untaggedTotal },
  ];

  return (
    <div className="space-y-2">
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="overflow-x-auto pb-2">
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={(e) => void onDragEnd(e)}>
          <div className="flex min-h-[calc(100vh-17rem)] gap-4">
            {cols.map((c) => (
              <TagColumn
                key={c.id}
                id={c.id}
                title={c.title}
                color={c.color}
                total={c.total}
                limit={data.limit}
                contacts={(columns[c.id] ?? []).map((id) => data.contacts[id]).filter((x): x is BoardContact => Boolean(x))}
                draggable={canEdit}
              />
            ))}
          </div>
          <DragOverlay>{active ? <ContactCard contact={active.contact} overlay /> : null}</DragOverlay>
        </DndContext>
      </div>
    </div>
  );
}

const TagColumn = memo(function TagColumn({
  id,
  title,
  color,
  total,
  limit,
  contacts,
  draggable,
}: {
  id: string;
  title: string;
  color: string;
  total: number;
  limit: number;
  contacts: BoardContact[];
  draggable: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex w-72 shrink-0 flex-col rounded-lg border border-border-strong bg-subtle transition-[box-shadow,border-color]",
        isOver && "border-brand ring-[3px] ring-brand-soft"
      )}
    >
      <div className="px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[13.5px] font-bold tracking-tight">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
          <span className="min-w-0 truncate">{title}</span>
        </span>
        <p className="mt-0.5 pl-3.5 text-xs tabular-nums text-text-3">
          {total} contacto{total === 1 ? "" : "s"}
          {total > limit ? ` · se muestran ${limit}` : ""}
        </p>
      </div>
      <div className="max-h-[calc(100vh-20rem)] min-h-24 flex-1 space-y-2 overflow-y-auto p-2">
        {contacts.map((c) => (
          <DraggableContact key={c.id} contact={c} column={id} draggable={draggable} />
        ))}
        {contacts.length === 0 && (
          <p className="rounded-md border border-dashed px-2 py-6 text-center text-xs text-text-3">
            {draggable ? "Suelta aquí un contacto" : "Sin contactos"}
          </p>
        )}
      </div>
    </div>
  );
});

function DraggableContact({
  contact,
  column,
  draggable,
}: {
  contact: BoardContact;
  column: string;
  draggable: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `${contact.id}|${column}`,
    disabled: !draggable,
  });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className={cn(isDragging && "opacity-40")}>
      <ContactCard contact={contact} />
    </div>
  );
}

function ContactCard({ contact, overlay }: { contact: BoardContact; overlay?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md border bg-background p-2 text-left",
        overlay && "shadow-lg"
      )}
    >
      <ContactAvatar name={contact.name} seed={contact.id} photoUrl={contact.photoUrl} size="sm" />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{contact.name}</p>
        {contact.phone && <p className="truncate text-xs text-text-3">{contact.phone}</p>}
      </div>
    </div>
  );
}
