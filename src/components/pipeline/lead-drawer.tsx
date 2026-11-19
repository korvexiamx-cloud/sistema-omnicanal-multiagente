"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MessageSquareText, Plus, X } from "lucide-react";
import {
  LEAD_ITEM_STATUS_LABEL,
  type FichaDto,
  type FichaValue,
  type LeadItemDto,
  type LeadItemStatus,
  type StageDto,
} from "@/lib/types";
import { cn, formatPhone } from "@/lib/utils";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { itemsTotal } from "@/lib/lead-items";
import { TONO_ESTADO, fechaCorta } from "@/components/leads/item-status";
import { ContactAvatar } from "@/components/avatar";
import { FichaPanel } from "@/components/ficha-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PriorityBadge } from "./priority-picker";
import type { BoardLead } from "./pipeline-client";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/**
 * El trato, abierto, sin salir del tablero.
 *
 * Antes el clic en una tarjeta no hacía nada: para ver de quién era había que
 * irse a la bandeja y volver, y revisando una columna de quince eso son treinta
 * viajes. El cajón contesta la pregunta "¿quién es y cómo va?" en el sitio
 * donde uno la hace.
 *
 * El cliente tiene UN trato; lo que quiso o compró (uno o varios servicios, a la vez o con el tiempo) vive en su
 * historial. La prioridad es automática (`lib/lead-priority.ts`): aquí solo se ve.
 */

const ESTADOS_MANUALES: LeadItemStatus[] = ["interesado", "agendado", "comprado"];

type CatalogoItem = {
  id: string;
  name: string;
  priceCents: number | null;
  offerPriceCents: number | null;
  currency: string | null;
};

/** El precio vigente de un artículo: el de oferta si es menor al normal. */
function precioVigente(c: CatalogoItem): number | null {
  if (c.priceCents === null) return null;
  return c.offerPriceCents !== null && c.offerPriceCents < c.priceCents ? c.offerPriceCents : c.priceCents;
}

export function LeadDrawer({
  lead,
  stages,
  currency,
  onClose,
  onMoveStage,
  onDelete,
  onItemsChanged,
}: {
  lead: BoardLead;
  stages: StageDto[];
  /** Moneda del negocio, para los servicios que se guardaron sin la suya. */
  currency: string;
  onClose: () => void;
  /** Pasa por el mismo camino que el arrastre: perder exige motivo. */
  onMoveStage: (stageId: string) => void;
  onDelete: () => void;
  /** El historial cambió: el tablero vuelve a pedir el concepto de la tarjeta. */
  onItemsChanged: () => void;
}) {
  const [ficha, setFicha] = useState<FichaDto>({});
  const [items, setItems] = useState<LeadItemDto[]>([]);
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>([]);
  const [agregando, setAgregando] = useState(false);
  const [catalogoId, setCatalogoId] = useState("");
  const [concepto, setConcepto] = useState("");
  const [precio, setPrecio] = useState("");
  const [estado, setEstado] = useState<LeadItemStatus>("interesado");
  const [error, setError] = useState<string | null>(null);

  const contactId = lead.contact.id;
  const catalogSeleccionado = catalogo.find((c) => c.id === catalogoId) ?? null;
  const total = itemsTotal(items, currency);

  const cargarFicha = useCallback(async () => {
    const detail = await fetch(`/api/contacts/${contactId}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    setFicha(detail?.contact?.ficha ?? {});
  }, [contactId]);

  const cargarItems = useCallback(async () => {
    const res = await fetch(`/api/pipeline/leads/${lead.id}/items`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    setItems((res?.items as LeadItemDto[] | undefined) ?? []);
  }, [lead.id]);

  useEffect(() => {
    void cargarFicha();
    void cargarItems();
  }, [cargarFicha, cargarItems]);

  // El Catálogo es opcional (bandera): sin él, el historial se captura con concepto libre.
  useEffect(() => {
    void fetch("/api/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: CatalogoItem[] } | null) => {
        if (d?.items) {
          setCatalogo(
            d.items.map((i) => ({
              id: i.id,
              name: i.name,
              priceCents: i.priceCents ?? null,
              offerPriceCents: i.offerPriceCents ?? null,
              currency: i.currency ?? null,
            }))
          );
        }
      })
      .catch(() => null);
  }, []);

  // Escape cierra: un cajón que solo se cierra con el ratón estorba a quien
  // revisa el tablero con el teclado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function guardarFicha(patch: Record<string, FichaValue | null>) {
    setFicha((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      return next;
    });
    await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ficha: patch }),
    }).catch(() => null);
    void cargarFicha();
  }

  async function agregarItem() {
    setError(null);
    // El precio es opcional: vacío = el del Catálogo (si el servicio viene de ahí) o sin precio.
    const monto = precio.trim() ? parseMoneyToCents(precio) : null;
    if (precio.trim() && monto === null) {
      setError("No se entiende ese precio.");
      return;
    }
    const extra = monto !== null ? { amountCents: monto } : {};
    const body = catalogoId
      ? { catalogItemId: catalogoId, status: estado, ...extra }
      : { concept: concepto.trim(), status: estado, ...extra };
    if (!catalogoId && !concepto.trim()) {
      setError("Elige un servicio del Catálogo o escribe el concepto.");
      return;
    }
    const res = await fetch(`/api/pipeline/leads/${lead.id}/items`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      setError("No se pudo agregar.");
      return;
    }
    setAgregando(false);
    setCatalogoId("");
    setConcepto("");
    setPrecio("");
    setEstado("interesado");
    await cargarItems();
    onItemsChanged();
  }

  async function quitarItem(itemId: string) {
    await fetch(`/api/pipeline/leads/${lead.id}/items/${itemId}`, { method: "DELETE" }).catch(() => null);
    await cargarItems();
    onItemsChanged();
  }

  async function cambiarEstado(itemId: string, status: LeadItemStatus) {
    await fetch(`/api/pipeline/leads/${lead.id}/items/${itemId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }).catch(() => null);
    await cargarItems();
    onItemsChanged();
  }

  return (
    <>
      {/* Velo: cerrar tocando fuera es lo que uno intenta primero. */}
      <button
        aria-label="Cerrar el trato"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 z-40 bg-overlay"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Trato de ${lead.contact.name}`}
        className="fixed inset-y-0 right-0 z-50 flex w-[min(360px,92vw)] flex-col border-l bg-background shadow-pop"
      >
        <header className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="kicker text-text-2">
            Trato
          </h3>
          <button
            onClick={onClose}
            aria-label="Cerrar el panel del trato"
            className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          {/* Quién */}
          <section className="border-b p-4">
            <div className="flex items-center gap-3">
              <ContactAvatar
                name={lead.contact.name}
                seed={lead.contact.id}
                photoUrl={lead.contact.photoUrl}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-[650]">{lead.contact.name}</p>
                <p className="text-xs text-text-3">
                  {formatPhone(lead.contact.phone)}
                </p>
              </div>
            </div>

            {lead.conversationId ? (
              <Link
                href={`/comunicacion/bandeja?contact=${lead.contact.id}`}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-md border bg-secondary px-3 py-2 text-sm font-medium hover:bg-accent"
              >
                <MessageSquareText className="h-4 w-4" /> Abrir conversación
              </Link>
            ) : (
              <p className="mt-3 text-xs text-text-3">
                Todavía no hay conversación con este contacto.
              </p>
            )}
          </section>

          {/* Qué quiere o compró: historial de servicios */}
          <section className="border-b p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="kicker">Servicios</p>
              {!agregando && (
                <button
                  onClick={() => setAgregando(true)}
                  className="flex items-center gap-1 text-xs font-medium text-brand-text hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Agregar
                </button>
              )}
            </div>

            {agregando && (
              <div className="mb-3 space-y-2 rounded-md border bg-secondary p-2.5">
                {catalogo.length > 0 && (
                  <select
                    value={catalogoId}
                    onChange={(e) => setCatalogoId(e.target.value)}
                    aria-label="Servicio del Catálogo"
                    className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                  >
                    <option value="">Elegir del Catálogo…</option>
                    {catalogo.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                {!catalogoId && (
                  <Input
                    value={concepto}
                    onChange={(e) => setConcepto(e.target.value)}
                    placeholder={catalogo.length > 0 ? "…o escribe el concepto" : "Concepto (ej. Consulta o producto)"}
                    aria-label="Concepto"
                    className="h-8 text-sm"
                  />
                )}
                <Input
                  value={precio}
                  onChange={(e) => setPrecio(e.target.value)}
                  placeholder={
                    catalogSeleccionado && precioVigente(catalogSeleccionado) !== null
                      ? `Precio: ${formatMoneyCents(precioVigente(catalogSeleccionado), catalogSeleccionado.currency ?? currency)} (del Catálogo)`
                      : "Precio cobrado (opcional)"
                  }
                  aria-label="Precio del servicio"
                  inputMode="decimal"
                  className="h-8 text-sm"
                />
                <div className="flex flex-wrap gap-1.5">
                  {ESTADOS_MANUALES.map((st) => (
                    <button
                      key={st}
                      onClick={() => setEstado(st)}
                      aria-pressed={estado === st}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs transition-colors",
                        estado === st ? TONO_ESTADO[st] : "text-text-2 hover:bg-accent"
                      )}
                    >
                      {LEAD_ITEM_STATUS_LABEL[st]}
                    </button>
                  ))}
                </div>
                {error && <p className="text-xs text-destructive">{error}</p>}
                <div className="flex gap-1.5">
                  <Button size="sm" onClick={() => void agregarItem()}>
                    Guardar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAgregando(false);
                      setError(null);
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            )}

            {items.length === 0 && !agregando ? (
              <p className="text-xs text-text-3">Todavía no hay servicios registrados.</p>
            ) : (
              <ul className="space-y-2">
                {items.map((it) => (
                  <li key={it.id} className="rounded-md border p-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className={cn("min-w-0 text-sm font-medium", it.status === "cancelado" && "text-text-3 line-through")}>
                        {it.concept}
                      </p>
                      {it.source === "manual" && (
                        <button
                          onClick={() => void quitarItem(it.id)}
                          aria-label={`Quitar ${it.concept}`}
                          className="rounded p-0.5 text-text-3 hover:bg-accent hover:text-foreground"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                        </button>
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      {it.source === "manual" ? (
                        <select
                          value={it.status}
                          onChange={(e) => void cambiarEstado(it.id, e.target.value as LeadItemStatus)}
                          aria-label={`Estado de ${it.concept}`}
                          className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", TONO_ESTADO[it.status])}
                        >
                          {(Object.keys(LEAD_ITEM_STATUS_LABEL) as LeadItemStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {LEAD_ITEM_STATUS_LABEL[st]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", TONO_ESTADO[it.status])}>
                          {LEAD_ITEM_STATUS_LABEL[it.status]}
                        </span>
                      )}
                      <span className="flex items-center gap-2 text-xs text-text-3">
                        {it.amountCents !== null && (
                          <span
                            className={cn(
                              "text-xs font-semibold tabular-nums text-foreground",
                              it.status === "cancelado" && "font-normal text-text-3 line-through"
                            )}
                          >
                            {formatMoneyCents(it.amountCents, it.currency ?? currency)}
                          </span>
                        )}
                        {fechaCorta(it.occurredAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {total && (
              <p className="mt-3 flex items-center justify-between border-t pt-2 text-xs">
                <span className="text-text-3">Total (sin cancelados)</span>
                <span className="text-sm font-semibold tabular-nums">{formatMoneyCents(total.cents, total.currency)}</span>
              </p>
            )}
          </section>

          {/* A quién atender primero: automática */}
          <section className="border-b p-4">
            <p className="mb-2 kicker">
              Prioridad
            </p>
            {lead.priority ? (
              <PriorityBadge value={lead.priority} />
            ) : (
              <p className="text-xs text-text-3">Sin prioridad</p>
            )}
            <p className="mt-1.5 text-xs text-text-3">Se calcula sola según la etapa, las citas y la actividad.</p>
          </section>

          {/* Dónde va */}
          <section className="border-b p-4">
            <p className="mb-2 kicker">
              Etapa
            </p>
            <div className="flex flex-wrap gap-1.5">
              {stages.map((s) => {
                const actual = s.id === lead.stageId;
                return (
                  <button
                    key={s.id}
                    onClick={() => !actual && onMoveStage(s.id)}
                    aria-pressed={actual}
                    aria-label={`Mover a ${s.name}`}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-colors",
                      actual
                        ? "border-brand bg-brand-tint font-semibold text-brand-text"
                        : "border-border text-text-2 hover:bg-accent"
                    )}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Qué se sabe */}
          <FichaPanel ficha={ficha} onSave={guardarFicha} />

          <section className="border-t pt-3">
            <button
              type="button"
              className="text-sm font-medium text-destructive hover:underline"
              onClick={async () => {
                if (
                  !await confirmDialog(
                    `¿Quitar a ${lead.contact.name} del pipeline? Se borra el lead y su historial de etapas; el contacto y sus conversaciones se conservan.`
                  )
                )
                  return;
                if (
                  !await confirmDialog(
                    "Última confirmación: ¿seguro que quieres eliminar DEFINITIVAMENTE este lead?"
                  )
                )
                  return;
                onDelete();
              }}
            >
              Eliminar lead del pipeline
            </button>
          </section>
        </div>
      </aside>
    </>
  );
}
