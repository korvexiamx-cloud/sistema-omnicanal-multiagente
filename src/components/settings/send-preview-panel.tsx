"use client";

import { useEffect, useState } from "react";
import { Eye, RefreshCw } from "lucide-react";
import { SendPreviewBubble, type SendPreviewData } from "@/components/inbox/send-preview";
import { Button } from "@/components/ui/button";
import { CHANNEL_LABEL, CHANNEL_ORDER, type Channel } from "@/lib/channels";

/**
 * «Vista previa»: cómo le llega al cliente lo que se manda desde esa pantalla (un artículo del Catálogo, un lugar…).
 * El servidor la arma con las MISMAS funciones del envío, así que lo que se ve es lo que sale; se pide al abrirla y de
 * nuevo cuando algo cambia (`refreshKey`) o se elige otro canal. `endpoint` responde `{ preview }` al `?channel=`.
 */
export function SendPreviewPanel({
  endpoint,
  refreshKey,
  title = "Vista previa: cómo se ve al enviarlo",
}: {
  endpoint: string;
  refreshKey: string | number;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<Channel>("whatsapp");
  const [tick, setTick] = useState(0);
  const [preview, setPreview] = useState<SendPreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    fetch(`${endpoint}?channel=${channel}`)
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as { preview?: SendPreviewData } | null;
        if (cancelled) return;
        if (res.ok && body?.preview) setPreview(body.preview);
        else setFailed(true);
      })
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open, endpoint, channel, refreshKey, tick]);

  return (
    <div className="mt-3 rounded-md border bg-muted/20">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Eye className="h-4 w-4" />
        {title}
        <span className="ml-auto text-xs font-normal text-muted-foreground">{open ? "Ocultar" : "Ver"}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`prev-ch-${endpoint}`} className="text-xs text-muted-foreground">
              Canal:
            </label>
            <select
              id={`prev-ch-${endpoint}`}
              className="h-7 rounded-md border bg-background px-1.5 text-xs"
              value={channel}
              onChange={(e) => setChannel(e.target.value as Channel)}
            >
              {CHANNEL_ORDER.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABEL[c]}
                </option>
              ))}
            </select>
            <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setTick((t) => t + 1)}>
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </Button>
          </div>
          {failed ? (
            <p className="text-sm text-destructive">No se pudo armar la vista previa. Intenta de nuevo.</p>
          ) : (
            <SendPreviewBubble preview={preview} loading={loading} />
          )}
        </div>
      )}
    </div>
  );
}
