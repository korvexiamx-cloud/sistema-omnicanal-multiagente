"use client";

import { cachedGet } from "@/lib/client-cache";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PRIORITIES, PRIORITY_LABEL, type Priority } from "@/lib/tickets";

type Member = { userId: string; name: string };

/**
 * Nuevo ticket. Desde una conversación de la Bandeja llega con el contacto y la
 * conversación ya ligados (`conversationId`/`contactName`); desde /tickets no.
 */
export function TicketDialog({
  conversationId,
  contactName,
  defaultTitle = "",
  onClose,
  onCreated,
}: {
  conversationId?: string;
  contactName?: string;
  defaultTitle?: string;
  onClose: () => void;
  onCreated: (ticket: { id: string; number: number }) => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("media");
  const [assignedToUserId, setAssignedToUserId] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await cachedGet("/api/settings/team").catch(() => null);
      if (!res?.ok) return;
      setMembers(((await res.json()) as { members: Member[] }).members);
    })();
  }, []);

  async function save() {
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/tickets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        description: description.trim() || null,
        priority,
        conversationId: conversationId ?? null,
        assignedToUserId: assignedToUserId || null,
      }),
    }).catch(() => null);
    setSaving(false);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) return setError(body?.error?.message ?? "No se pudo crear el ticket");
    onCreated(body.ticket);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Nuevo ticket"
    >
      <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-lg border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 font-semibold">Nuevo ticket</h3>
        {contactName && <p className="mb-3 text-xs text-muted-foreground">Cliente: {contactName} · ligado a esta conversación</p>}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="tk-title">Título</label>
            <Input id="tk-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. No llegó mi pedido" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="tk-desc">Descripción (opcional)</label>
            <Textarea id="tk-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="tk-pri">Prioridad</label>
              <Select id="tk-pri" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="tk-as">Responsable</label>
              <Select id="tk-as" value={assignedToUserId} onChange={(e) => setAssignedToUserId(e.target.value)}>
                <option value="">Sin asignar</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>{m.name}</option>
                ))}
              </Select>
            </div>
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!title.trim() || saving} onClick={() => void save()}>
            {saving ? "Creando…" : "Crear ticket"}
          </Button>
        </div>
      </div>
    </div>
  );
}
