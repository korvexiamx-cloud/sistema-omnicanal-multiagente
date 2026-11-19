"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Link = {
  googleEmail: string | null;
  status: "connected" | "error";
  lastSyncedAt: string | null;
  lastError: string | null;
};

type Status = { configured: boolean; canEdit?: boolean; link: Link | null };

const RESULT: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Google Calendar conectado. En unos segundos se traen tus eventos ocupados." },
  cancelled: { ok: false, text: "Cancelaste la conexión con Google." },
  denied: { ok: false, text: "Google no dio el permiso. Vuelve a conectar y acepta el acceso al calendario." },
  forbidden: { ok: false, text: "No tienes permiso para conectar este calendario." },
  error: { ok: false, text: "No se pudo conectar con Google. Inténtalo de nuevo." },
};

function ago(iso: string | null): string {
  if (!iso) return "aún no sincroniza";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}

/**
 * Conexión con Google Calendar de UNA persona (`kind="pro"`, `id` = userId) o de
 * UNA ubicación (`kind="loc"`, `id` = id de la ubicación). Sin credenciales de
 * la app de Google en la instancia no se muestra nada.
 */
export function GoogleCalendarCard({ kind, id }: { kind: "pro" | "loc"; id: string }) {
  const base = kind === "pro" ? `/api/team/agenda/${id}/google` : `/api/calendar/locations/${id}/google`;
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(base).catch(() => null);
    if (res?.ok) setStatus((await res.json()) as Status);
  }, [base]);

  useEffect(() => {
    void load();
    // Vuelta del consentimiento de Google: ?google=ok|cancelled|…
    const q = new URLSearchParams(window.location.search).get("google");
    if (q && RESULT[q]) setMsg(RESULT[q]);
  }, [load]);

  async function connect() {
    setBusy(true);
    setMsg(null);
    const res = await fetch(base, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ back: window.location.pathname }),
    }).catch(() => null);
    const b = await res?.json().catch(() => null);
    if (!res?.ok || !b?.url) {
      setBusy(false);
      return setMsg({ ok: false, text: b?.error?.message ?? "No se pudo iniciar la conexión" });
    }
    window.location.href = b.url as string;
  }

  async function disconnect() {
    if (!await confirmDialog("¿Desconectar Google Calendar? Se quitan los horarios que traía de Google; los eventos que ya están en Google se quedan.")) return;
    setBusy(true);
    await fetch(base, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    setMsg(null);
    void load();
  }

  if (!status || !status.configured) return null;
  const link = status.link;
  const canEdit = status.canEdit ?? true;
  const what = kind === "pro" ? "tu calendario" : "el calendario de esta ubicación";

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
      <p className="font-medium">Google Calendar</p>
      {!link ? (
        <>
          <p className="text-xs text-muted-foreground">
            Conecta {what}: las citas del CRM aparecen allá y lo que ya tienes ocupado en Google deja de ofrecerse a los clientes.
          </p>
          {canEdit && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void connect()}>
              Conectar Google Calendar
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="text-xs">
            {link.status === "connected" ? (
              <>
                Conectado{link.googleEmail ? ` a ${link.googleEmail}` : ""} · sincronizado {ago(link.lastSyncedAt)}
              </>
            ) : (
              <span className="text-destructive">
                La conexión se perdió{link.googleEmail ? ` (${link.googleEmail})` : ""}: reconéctala para que sigan sincronizando las citas.
              </span>
            )}
          </p>
          {link.status === "connected" && link.lastError && (
            <p className="text-xs text-amber-600">Última sincronización con problemas: reintenta en unos minutos.</p>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {link.status === "error" && (
                <Button size="sm" disabled={busy} onClick={() => void connect()}>
                  Reconectar
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void disconnect()}>
                Desconectar
              </Button>
            </div>
          )}
        </>
      )}
      {msg && <p className={msg.ok ? "text-xs text-brand-text" : "text-xs text-destructive"}>{msg.text}</p>}
    </div>
  );
}
