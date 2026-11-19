"use client";

import { useEffect, useState } from "react";
import { LEAD_ITEM_STATUS_LABEL, type LeadItemDto } from "@/lib/types";
import { itemsTotal } from "@/lib/lead-items";
import { formatMoneyCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { TONO_ESTADO, fechaCorta } from "./item-status";

/**
 * Historial de servicios/compras de UN contacto, abierto desde su fila en Contactos: qué se le dio o agendó, cuándo,
 * en qué estado y cuánto se cobró. Solo lectura: agregar o quitar se hace desde el trato en el Pipeline.
 */
export function ItemsHistoryDialog({
  contactId,
  contactName,
  onClose,
}: {
  contactId: string;
  contactName: string;
  onClose: () => void;
}) {
  const [items, setItems] = useState<LeadItemDto[] | null>(null);
  const [currency, setCurrency] = useState("MXN");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/contacts/${contactId}/items`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: LeadItemDto[]; currency?: string } | null) => {
        if (!alive) return;
        if (!d?.items) {
          setFailed(true);
          return;
        }
        setItems(d.items);
        if (d.currency) setCurrency(d.currency);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [contactId]);

  const total = items ? itemsTotal(items, currency) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Historial de servicios de ${contactName}`}
    >
      <div
        className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="font-semibold">Historial de {contactName}</h3>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cerrar
          </Button>
        </div>

        {failed && <p className="text-sm text-destructive">No se pudo cargar el historial.</p>}
        {!failed && items === null && <p className="text-sm text-text-3">Cargando…</p>}
        {items && items.length === 0 && (
          <p className="text-sm text-text-3">
            Todavía no tiene servicios registrados. Se agregan solos al agendar una cita, o a mano desde su trato en el
            Pipeline.
          </p>
        )}
        {items && items.length > 0 && (
          <ul className="divide-y rounded-md border">
            {items.map((it) => (
              <li key={it.id} className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className={cn("text-sm font-medium", it.status === "cancelado" && "text-text-3 line-through")}>
                    {it.concept}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", TONO_ESTADO[it.status])}>
                      {LEAD_ITEM_STATUS_LABEL[it.status]}
                    </span>
                    <span className="text-xs text-text-3">{fechaCorta(it.occurredAt)}</span>
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-sm font-semibold tabular-nums",
                    it.status === "cancelado" && "text-text-3 line-through",
                    it.amountCents === null && "font-normal text-text-3"
                  )}
                >
                  {it.amountCents === null ? "Sin precio" : formatMoneyCents(it.amountCents, it.currency ?? currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {total && (
          <p className="mt-3 flex items-center justify-between border-t pt-3 text-sm">
            <span className="text-text-3">
              Total ({total.count} {total.count === 1 ? "servicio" : "servicios"}, sin cancelados)
            </span>
            <span className="font-semibold tabular-nums">{formatMoneyCents(total.cents, total.currency)}</span>
          </p>
        )}
      </div>
    </div>
  );
}
