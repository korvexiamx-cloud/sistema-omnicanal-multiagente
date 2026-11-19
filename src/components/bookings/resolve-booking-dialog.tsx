"use client";

import { useEffect, useState } from "react";
import { MANUAL_PAYMENT_METHODS, MANUAL_PAYMENT_METHOD_LABEL, type ManualPaymentMethod } from "@/lib/payments-summary";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import type { LeadItemDto } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

/**
 * «Se realizó la cita»: marca la cita como realizada y, si se quiere, registra la venta: el cobro (un pago manual, con el
 * monto del servicio ya puesto) y pasar al contacto a CLIENTE. Solo aparece si el negocio encendió «Resolver citas pasadas»
 * en Ajustes → Agenda; con eso apagado, «Realizada» marca la cita directo, como siempre.
 */
export type ResolvableBooking = {
  id: string;
  contact: { id: string; name: string } | null;
  serviceName: string | null;
  partySize?: number;
};

export function ResolveBookingDialog({
  booking,
  currency,
  canRegisterSale,
  busy,
  onClose,
  onConfirm,
}: {
  booking: ResolvableBooking;
  currency: string;
  /** Puede registrar cobros (permiso «Cobrar / pagos» y Pagos encendido): sin esto solo se ofrece pasar a CLIENTE. */
  canRegisterSale: boolean;
  busy: boolean;
  onClose: () => void;
  /** Marca la cita realizada con esta venta; devuelve un mensaje si falló. */
  onConfirm: (sale: {
    amountCents?: number;
    method?: ManualPaymentMethod;
    note?: string | null;
    leadItemId?: string | null;
    markClient?: boolean;
  }) => Promise<string | null>;
}) {
  const [item, setItem] = useState<LeadItemDto | null>(null);
  const [charge, setCharge] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ManualPaymentMethod>("efectivo");
  const [note, setNote] = useState("");
  const [markClient, setMarkClient] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  // El servicio de ESTA cita trae el monto que se le calculó: se propone como el cobro.
  useEffect(() => {
    if (!booking.contact) return;
    let alive = true;
    void fetch(`/api/contacts/${booking.contact.id}/items`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: LeadItemDto[] } | null) => {
        if (!alive) return;
        const mine = d?.items?.find((i) => i.bookingId === booking.id) ?? null;
        setItem(mine);
        if (mine?.amountCents != null && mine.amountCents > 0) {
          setAmount((mine.amountCents / 100).toFixed(2));
          setCharge(true);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [booking.contact, booking.id]);

  const cents = amount.trim() ? parseMoneyToCents(amount) : null;
  const invalidAmount = charge && (cents === null || cents <= 0);

  async function confirm() {
    setErr(null);
    if (invalidAmount) return setErr("Escribe el monto cobrado o desmarca «Registrar el cobro».");
    const e = await onConfirm({
      ...(charge && cents && cents > 0 ? { amountCents: cents, method, note: note.trim() || null, leadItemId: item?.id ?? null } : {}),
      markClient,
    });
    if (e) setErr(e);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={onClose}>
      <div
        className="max-h-[90dvh] w-full max-w-sm space-y-3 overflow-y-auto rounded-lg border bg-card p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Cita realizada"
      >
        <div className="flex items-start">
          <div className="flex-1">
            <p className="font-semibold uppercase">Se realizó la cita</p>
            <p className="text-sm text-text-3">
              {booking.contact?.name ?? "Cliente"}
              {booking.serviceName ? ` · ${booking.serviceName}` : ""}
              {(booking.partySize ?? 1) > 1 ? ` · ${booking.partySize} personas` : ""}
            </p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-text-3 hover:text-foreground">
            ✕
          </button>
        </div>

        {canRegisterSale && (
          <div className="space-y-2 rounded-md border p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-4 w-4" checked={charge} onChange={(e) => setCharge(e.target.checked)} />
              Registrar el cobro
            </label>
            {charge && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="rs-amount">Monto ({currency})</Label>
                    <Input
                      id="rs-amount"
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      aria-invalid={invalidAmount}
                      placeholder="650"
                    />
                    {cents !== null && cents > 0 && <p className="text-xs text-text-3">{formatMoneyCents(cents, currency)}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="rs-method">Método</Label>
                    <Select id="rs-method" value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
                      {MANUAL_PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {MANUAL_PAYMENT_METHOD_LABEL[m]}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional)" aria-label="Nota del cobro" />
              </div>
            )}
          </div>
        )}

        {booking.contact && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={markClient} onChange={(e) => setMarkClient(e.target.checked)} />
            Pasar a {booking.contact.name} a CLIENTE (cuenta como venta)
          </label>
        )}

        {err && <p className="text-sm text-destructive">{err}</p>}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void confirm()}>
            {busy ? "Guardando…" : "Marcar como realizada"}
          </Button>
        </div>
      </div>
    </div>
  );
}
