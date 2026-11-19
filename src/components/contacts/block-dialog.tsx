"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { BLOCK_REASONS, type BlockEventDto, type BlockReasonId } from "@/lib/contact-block";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/**
 * Bloquear un contacto (solo dentro del CRM). Motivo obligatorio de una lista;
 * con «Otro» la nota también lo es. No toca WhatsApp, Instagram, Messenger ni Telegram.
 */
export function BlockDialog({
  contactId,
  contactName,
  onClose,
  onDone,
}: {
  contactId: string;
  contactName: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState<BlockReasonId | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noteMissing = reason === "otro" && note.trim() === "";

  async function confirm() {
    if (!reason || noteMissing) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/contacts/${contactId}/block`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason, note: note.trim() || undefined }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return setError(d?.error?.message ?? "No se pudo bloquear. Inténtalo de nuevo.");
    }
    onDone();
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Bloquear contacto" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-lg border bg-background p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold">Bloquear a {contactName}</h3>
            <p className="mt-1 text-xs text-text-3">
              Solo dentro del CRM: puede seguir escribiendo, pero el agente no le responde, no se le manda nada
              (difusión, citas, automáticos) y sus mensajes se guardan sin avisar. Es reversible.
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="text-text-3 hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="block-reason">Motivo (obligatorio)</Label>
            <select
              id="block-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value as BlockReasonId | "")}
              className="h-10 w-full rounded-md border border-border-strong bg-background px-3 text-sm"
            >
              <option value="">Elige un motivo…</option>
              {BLOCK_REASONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="block-note">{reason === "otro" ? "Nota (obligatoria con «Otro»)" : "Nota (opcional)"}</Label>
            <Textarea id="block-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Más contexto para quien lo vea después" />
          </div>
          {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button size="sm" onClick={() => void confirm()} disabled={busy || !reason || noteMissing}>
              {busy ? "Bloqueando…" : "Bloquear contacto"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Desbloquea (conserva el historial). Devuelve true si salió bien. */
export async function unblockContact(contactId: string): Promise<boolean> {
  const res = await fetch(`/api/contacts/${contactId}/block`, { method: "DELETE" }).catch(() => null);
  return Boolean(res?.ok);
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });

/** Historial de bloqueos y desbloqueos de un contacto (quién, cuándo y por qué). */
export function BlockHistory({ contactId, refreshKey = 0 }: { contactId: string; refreshKey?: number }) {
  const [events, setEvents] = useState<BlockEventDto[] | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const res = await fetch(`/api/contacts/${contactId}/block`).catch(() => null);
      if (!res?.ok || !alive) return;
      setEvents(((await res.json()) as { events: BlockEventDto[] }).events);
    })();
    return () => {
      alive = false;
    };
  }, [contactId, refreshKey]);
  if (!events || events.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-text-3">Historial de bloqueos</p>
      <ul className="space-y-1 text-xs text-text-2">
        {events.map((e) => (
          <li key={e.id}>
            {e.action === "block" ? "Bloqueado" : "Desbloqueado"} por {e.actorName ?? "alguien del equipo"} · {fmt(e.at)}
            {e.action === "block" && e.reasonLabel ? ` · ${e.reasonLabel}` : ""}
            {e.note ? ` — ${e.note}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
