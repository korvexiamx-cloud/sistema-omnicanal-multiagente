"use client";

import { useEffect, useMemo, useState } from "react";
import { formatMoneyCents } from "@/lib/money";
import { SendPreviewBubble, type SendPreviewData } from "@/components/inbox/send-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Item = {
  id: string;
  name: string;
  kind: string;
  category: string | null;
  priceCents: number | null;
  offerPriceCents: number | null;
  currency: string | null;
  available: boolean;
  mediaCount: number;
};

/** Se pide una vez por sesión de la página: el botón del compositor solo aparece si hay catálogo (y está encendido). */
let cache: Promise<Item[] | null> | null = null;
export function loadSendableItems(force = false): Promise<Item[] | null> {
  if (!cache || force) {
    cache = fetch("/api/catalog/sendable")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: Item[] } | null) => d?.items ?? null)
      .catch(() => null);
  }
  return cache;
}

/**
 * Mandar a mano un artículo del Catálogo (ficha con precio + fotos/video) al chat abierto: para cuando la IA está apagada
 * o la persona quiere decidir qué enviar. Sale igual que cuando lo manda el agente.
 */
export function CatalogPicker({
  conversationId,
  onClose,
  onSent,
}: {
  conversationId: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<Item | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<SendPreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadSendableItems(true).then((r) => alive && setItems(r ?? []));
    return () => {
      alive = false;
    };
  }, []);

  // Vista previa del artículo elegido; se rehace (con una pausa) al escribir el mensaje que lo acompaña.
  useEffect(() => {
    if (!pick) return;
    let alive = true;
    setLoadingPreview(true);
    const timer = setTimeout(
      () => {
        void fetch(`/api/conversations/${conversationId}/catalog/preview`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ itemId: pick.id, note: note.trim() || null }),
        })
          .then(async (res) => {
            const d = (await res.json().catch(() => null)) as {
              preview?: SendPreviewData;
              message?: string;
              error?: { message?: string };
            } | null;
            if (!alive) return;
            if (res.ok && d?.preview) {
              setPreview(d.preview);
              setErr(null);
            } else {
              setErr(d?.error?.message ?? d?.message ?? "No se pudo armar la vista previa");
            }
          })
          .catch(() => alive && setErr("No se pudo armar la vista previa"))
          .finally(() => alive && setLoadingPreview(false));
      },
      note ? 400 : 0
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [pick, note, conversationId]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items ?? []).filter(
      (i) => !needle || i.name.toLowerCase().includes(needle) || (i.category ?? "").toLowerCase().includes(needle)
    );
  }, [items, q]);

  async function send() {
    if (!pick) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/catalog`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId: pick.id, note: note.trim() || null }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => null)) as { message?: string; error?: { message?: string } } | null;
        setErr(d?.error?.message ?? d?.message ?? "No se pudo enviar el artículo");
        return;
      }
      onSent();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const price = (i: Item) => {
    const cents = i.offerPriceCents != null && i.priceCents != null && i.offerPriceCents < i.priceCents ? i.offerPriceCents : i.priceCents;
    return cents == null ? "Precio a consultar" : formatMoneyCents(cents, i.currency || "MXN");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[85dvh] w-full max-w-md flex-col gap-3 rounded-lg border bg-card p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Enviar del catálogo"
      >
        <div className="flex items-start">
          <div className="flex-1">
            <p className="font-semibold uppercase">Enviar del catálogo</p>
            <p className="text-sm text-text-3">Sale la ficha con su precio y las fotos o el video del artículo.</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-text-3 hover:text-foreground">
            ✕
          </button>
        </div>

        {!pick ? (
          <>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar artículo…" aria-label="Buscar artículo" autoFocus />
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
              {items === null && <p className="py-4 text-center text-sm text-text-3">Cargando…</p>}
              {items !== null && shown.length === 0 && (
                <p className="py-4 text-center text-sm text-text-3">
                  {items.length === 0 ? "Aún no hay artículos en el catálogo." : "Sin resultados."}
                </p>
              )}
              {shown.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setPick(i);
                  }}
                  className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-secondary"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{i.name}</span>
                    <span className="block truncate text-xs text-text-3">
                      {price(i)}
                      {i.category ? ` · ${i.category}` : ""}
                      {i.mediaCount > 0 ? ` · ${i.mediaCount} ${i.mediaCount === 1 ? "archivo" : "archivos"}` : " · solo texto"}
                      {!i.available ? " · no disponible" : ""}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            <p className="text-sm font-medium">{pick.name}</p>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Mensaje que lo acompañe (opcional)"
              aria-label="Mensaje que acompaña al artículo"
              maxLength={500}
            />
            <SendPreviewBubble preview={preview} loading={loadingPreview} />
            {err && <p className="text-sm text-destructive">{err}</p>}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPick(null)}>
                Atrás
              </Button>
              <Button size="sm" disabled={busy || loadingPreview || !preview} onClick={() => void send()}>
                {busy ? "Enviando…" : "Enviar al cliente"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
