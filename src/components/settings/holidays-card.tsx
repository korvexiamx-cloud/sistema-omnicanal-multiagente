"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { dayLabelOf } from "@/lib/closed-day";
import { expandDayRange, MAX_CLOSE_RANGE_DAYS } from "@/lib/holidays";

type Holiday = { date: string; name: string; official: boolean; closed: boolean };
type CloseResult = { date: string; status: "cerrado" | "ya_cerrado"; citas: number };

const label = (h: Holiday) => {
  const info = dayLabelOf(h.date);
  return `${info?.label ?? h.date} de ${h.date.slice(0, 4)}`;
};

/**
 * Días festivos: se cierran con un clic (bloqueo de día completo de todo el negocio). Los cerrados no se ofrecen ni se
 * agendan, y el agente le explica al cliente que ese día no hay atención. Nada se cierra solo: el negocio elige.
 */
export function HolidaysCard() {
  const [holidays, setHolidays] = useState<Holiday[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Cerrar un día o un periodo propio (vacaciones, fiesta local, el festivo de otro país…).
  const [own, setOwn] = useState({ from: "", to: "", name: "" });
  const [msg, setMsg] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/calendar/holidays").catch(() => null);
    if (res?.ok) setHolidays(((await res.json()) as { holidays: Holiday[] }).holidays);
    else setHolidays([]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function send(body: { close?: { date: string; name: string }[]; reopen?: string[] }) {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/calendar/holidays", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setMsg({ tone: "error", text: data?.error?.message ?? "No se pudo guardar. Intenta de nuevo." });
      return;
    }
    const data = (await res.json()) as { closed: CloseResult[]; reopened: string[] };
    const closedN = data.closed.filter((c) => c.status === "cerrado").length;
    const withBookings = data.closed.filter((c) => c.status === "cerrado" && c.citas > 0);
    const parts: string[] = [];
    if (closedN) parts.push(`${closedN} día${closedN === 1 ? "" : "s"} cerrado${closedN === 1 ? "" : "s"}`);
    if (data.reopened.length) parts.push(`${data.reopened.length} reabierto${data.reopened.length === 1 ? "" : "s"}`);
    if (withBookings.length) {
      parts.push(
        `Ojo: ${withBookings.map((c) => `${c.date} ya tenía ${c.citas} cita${c.citas === 1 ? "" : "s"} agendada${c.citas === 1 ? "" : "s"}`).join("; ")}. Esas citas no se tocaron: muévelas o avisa a esos clientes`
      );
    }
    setMsg({ tone: withBookings.length ? "warn" : "ok", text: parts.join(". ") || "Sin cambios." });
    setPicked(new Set());
    await load();
  }

  const ownDays = expandDayRange(own.from, own.to);
  const ownReady = !!ownDays && own.name.trim().length > 0;
  const open = (holidays ?? []).filter((h) => !h.closed);
  const toggle = (date: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(date)) n.delete(date);
      else n.add(date);
      return n;
    });

  return (
    <CollapsibleCard title="Días festivos" description="Cierra los festivos con un clic: ese día no se ofrece ni se agenda, y el agente le explica al cliente que no hay atención.">
      {holidays === null ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setPicked(new Set(open.filter((h) => h.official).map((h) => h.date)))}
            >
              Marcar los oficiales
            </Button>
            <Button size="sm" variant="ghost" disabled={busy || picked.size === 0} onClick={() => setPicked(new Set())}>
              Quitar marcas
            </Button>
            <Button
              size="sm"
              disabled={busy || picked.size === 0}
              onClick={() =>
                void send({ close: open.filter((h) => picked.has(h.date)).map((h) => ({ date: h.date, name: h.name })) })
              }
            >
              Cerrar los marcados{picked.size ? ` (${picked.size})` : ""}
            </Button>
          </div>
          {msg && (
            <p
              className={
                msg.tone === "error" ? "text-sm text-destructive" : msg.tone === "warn" ? "text-sm text-warning-text" : "text-sm text-success-text"
              }
            >
              {msg.text}
            </p>
          )}
          <ul className="divide-y rounded-lg border">
            {holidays.map((h) => (
              <li key={h.date} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                {h.closed ? (
                  <span className="inline-flex size-4 items-center justify-center rounded bg-muted text-xs">✓</span>
                ) : (
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={picked.has(h.date)}
                    disabled={busy}
                    onChange={() => toggle(h.date)}
                    aria-label={`Cerrar ${h.name}`}
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{h.name}</span>
                  <span className="ml-2 text-muted-foreground">{label(h)}</span>
                </span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {h.official ? "Oficial" : "Frecuente"}
                </span>
                {h.closed && (
                  <>
                    <span className="text-xs font-medium text-success-text">Cerrado</span>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send({ reopen: [h.date] })}>
                      Reabrir
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium">Cerrar otro día o un periodo</p>
            <p className="text-xs text-muted-foreground">
              Para vacaciones, una fiesta local o los festivos de otro país. Si es un solo día, deja «Hasta» vacío.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">
                Desde
                <input
                  type="date"
                  className="mt-1 block h-9 rounded-md border border-border-strong bg-background px-2 text-sm"
                  value={own.from}
                  onChange={(e) => setOwn((o) => ({ ...o, from: e.target.value }))}
                />
              </label>
              <label className="text-xs">
                Hasta (opcional)
                <input
                  type="date"
                  className="mt-1 block h-9 rounded-md border border-border-strong bg-background px-2 text-sm"
                  value={own.to}
                  min={own.from || undefined}
                  onChange={(e) => setOwn((o) => ({ ...o, to: e.target.value }))}
                />
              </label>
              <label className="min-w-40 flex-1 text-xs">
                Nombre (lo ve el equipo y el cliente)
                <input
                  type="text"
                  maxLength={100}
                  placeholder="Ej.: Vacaciones de verano"
                  className="mt-1 block h-9 w-full rounded-md border border-border-strong bg-background px-2 text-sm"
                  value={own.name}
                  onChange={(e) => setOwn((o) => ({ ...o, name: e.target.value }))}
                />
              </label>
              <Button
                size="sm"
                disabled={busy || !ownReady}
                onClick={() => {
                  if (!ownDays) return;
                  const name = own.name.trim();
                  setOwn({ from: "", to: "", name: "" });
                  void send({ close: ownDays.map((date) => ({ date, name })) });
                }}
              >
                Cerrar
              </Button>
            </div>
            {own.from && own.to && !ownDays && (
              <p className="text-xs text-destructive">
                Revisa las fechas: «Hasta» no puede ser antes de «Desde» y el periodo es de máximo {MAX_CLOSE_RANGE_DAYS} días.
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Todo esto es opcional: si tu negocio atiende en festivos (o es solo en línea), no marques nada. La lista es de
            México; para otro país usa «Cerrar otro día». «Oficial» = descanso obligatorio por ley. «Frecuente» = lo cierran muchos negocios, pero tú decides. Un día con
            citas ya agendadas se cierra para lo nuevo, pero esas citas no se tocan: te avisamos cuántas son.
          </p>
        </div>
      )}
    </CollapsibleCard>
  );
}
