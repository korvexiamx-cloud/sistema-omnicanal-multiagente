"use client";

import { useEffect, useState } from "react";
import { MANUAL_PAYMENT_METHODS, MANUAL_PAYMENT_METHOD_LABEL, type ManualPaymentMethod } from "@/lib/payments-summary";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import type { LeadItemDto } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

type FoundContact = { id: string; name: string; phone?: string | null };

/** Hoy en la zona del navegador, como «YYYY-MM-DD» (lo que espera un input de fecha). */
function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Registrar un pago manual (efectivo, transferencia, terminal…): a quién, cuánto, cómo pagó, cuándo y una nota. Si el
 * contacto tiene servicios en su historial se puede ligar el pago a uno. No manda nada al cliente ni mueve su etapa.
 */
export function ManualPaymentDialog({
  currency,
  onClose,
  onSaved,
}: {
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<FoundContact[]>([]);
  const [contact, setContact] = useState<FoundContact | null>(null);
  const [items, setItems] = useState<LeadItemDto[]>([]);
  const [itemId, setItemId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ManualPaymentMethod>("efectivo");
  const [date, setDate] = useState(todayLocal());
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (contact || q.trim().length < 2) {
      setFound([]);
      return;
    }
    const t = setTimeout(() => {
      void fetch(`/api/contacts?q=${encodeURIComponent(q.trim())}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { contacts?: FoundContact[] } | null) => setFound((d?.contacts ?? []).slice(0, 6)))
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [q, contact]);

  useEffect(() => {
    setItems([]);
    setItemId("");
    if (!contact) return;
    void fetch(`/api/contacts/${contact.id}/items`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: LeadItemDto[] } | null) => setItems((d?.items ?? []).filter((i) => i.status !== "cancelado")))
      .catch(() => undefined);
  }, [contact]);

  const cents = amount.trim() ? parseMoneyToCents(amount) : null;
  const invalidAmount = amount.trim().length > 0 && (cents === null || cents <= 0);

  async function save() {
    setErr(null);
    if (!contact) return setErr("Elige a quién se le cobró.");
    if (cents === null || cents <= 0) return setErr("Escribe el monto cobrado.");
    setSaving(true);
    const paidAt = date && date !== todayLocal() ? new Date(`${date}T12:00:00`).toISOString() : undefined;
    const res = await fetch("/api/payments/manual", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        amountCents: cents,
        method,
        ...(paidAt ? { paidAt } : {}),
        note: note.trim() || null,
        leadItemId: itemId || null,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setErr(body?.error?.message ?? "No se pudo guardar el pago.");
      return;
    }
    onSaved();
  }

  const field = "w-full rounded-md border bg-card px-2 py-1.5 text-sm";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={onClose}>
      <div
        className="max-h-[90dvh] w-full max-w-sm space-y-3 overflow-y-auto rounded-lg border bg-card p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Registrar pago manual"
      >
        <div className="flex items-center">
          <p className="flex-1 font-semibold uppercase">Registrar pago manual</p>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-text-3 hover:text-foreground">
            ✕
          </button>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mp-contact">¿A quién se le cobró?</Label>
          {contact ? (
            <div className="flex items-center justify-between rounded-md border bg-secondary px-2 py-1.5 text-sm">
              <span className="font-medium">{contact.name}</span>
              <button type="button" className="text-xs text-brand-text hover:underline" onClick={() => setContact(null)}>
                Cambiar
              </button>
            </div>
          ) : (
            <>
              <Input id="mp-contact" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o teléfono…" />
              {found.length > 0 && (
                <ul className="divide-y rounded-md border text-sm">
                  {found.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="w-full px-2 py-1.5 text-left hover:bg-accent"
                        onClick={() => {
                          setContact(c);
                          setQ("");
                        }}
                      >
                        {c.name}
                        {c.phone ? <span className="ml-2 text-xs text-text-3">{c.phone}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="mp-amount">Monto ({currency})</Label>
            <Input
              id="mp-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="650"
              aria-invalid={invalidAmount}
            />
            {cents !== null && cents > 0 && <p className="text-xs text-text-3">{formatMoneyCents(cents, currency)}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mp-method">Método</Label>
            <Select id="mp-method" value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
              {MANUAL_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {MANUAL_PAYMENT_METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mp-date">Fecha del pago</Label>
          <Input id="mp-date" type="date" max={todayLocal()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        {items.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="mp-item">¿De qué servicio? (opcional)</Label>
            <select id="mp-item" value={itemId} onChange={(e) => setItemId(e.target.value)} className={field}>
              <option value="">Sin ligar a un servicio</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.concept} · {new Date(i.occurredAt).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="mp-note">Nota (opcional)</Label>
          <Input id="mp-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej. anticipo, pagó en caja…" />
        </div>

        {err && <p className="text-sm text-destructive">{err}</p>}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? "Guardando…" : "Registrar pago"}
          </Button>
        </div>
      </div>
    </div>
  );
}
