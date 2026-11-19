"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type View = {
  blocks: { id: string; label: string; notes: string | null }[];
  upcoming: { id: string; label: string; minutes: number; contactName: string | null; notes: string | null }[];
  mode: "lugar" | "equipo" | "horario";
  peopleCount: number;
  nextSlots: { startUtc: string; day: string; time: string }[];
};

const MODE_TEXT: Record<View["mode"], string> = {
  lugar: "Se reserva el lugar directamente: los clientes reservan una hora y un tiempo, sin que intervenga una persona.",
  equipo: "Se atiende con citas de las personas del equipo asignadas a este lugar.",
  horario:
    "Lugar fijo: solo tiene horario de atención y no se maneja con citas por persona. Si tu equipo aún no está dado de alta, las citas del negocio se arman con el horario general conforme llega la gente.",
};

/** «lunes, 12 de octubre» a partir de un día ISO ya calculado en la zona del negocio. */
function dayTitle(dayIso: string): string {
  const d = new Date(`${dayIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dayIso;
  return d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
}

/**
 * «Agenda» de una ubicación, igual que la de cada persona: cierres del lugar (mantenimiento, evento
 * privado, vacaciones) y las próximas citas o reservas que caen ahí. El horario de apertura se edita
 * arriba; todo se lee de las mismas citas que ve el calendario.
 */
export function LocationAgendaPanel({ locationId, onChanged }: { locationId: string; onChanged?: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [blk, setBlk] = useState({ fromDay: "", toDay: "", allDay: true, startTime: "09:00", endTime: "18:00", notes: "" });
  const base = `/api/calendar/locations/${locationId}/agenda`;

  const load = useCallback(async () => {
    const res = await fetch(base).catch(() => null);
    if (res?.ok) setView((await res.json()) as View);
    else setMsg("No se pudo cargar la agenda");
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addBlock() {
    setMsg(null);
    if (!blk.fromDay || !blk.toDay) return setMsg("Elige el primer y el último día");
    const res = await fetch(`${base}/blocks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fromDay: blk.fromDay,
        toDay: blk.toDay,
        ...(blk.allDay ? {} : { startTime: blk.startTime, endTime: blk.endTime }),
        notes: blk.notes || null,
      }),
    }).catch(() => null);
    const b = await res?.json().catch(() => null);
    if (!res?.ok) return setMsg(b?.error?.message ?? "No se pudo cerrar el lugar");
    setBlk({ ...blk, fromDay: "", toDay: "", notes: "" });
    setMsg("Cierre agregado");
    await load();
    onChanged?.();
  }

  async function removeBlock(id: string) {
    const res = await fetch(`${base}/blocks/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) await load();
  }

  if (!view) return <p className="mt-3 text-xs text-muted-foreground">{msg ?? "Cargando agenda…"}</p>;

  return (
    <section className="mt-3 space-y-3 rounded-md border bg-muted/30 p-3">
      <p className="text-sm">
        <span className="font-semibold">Cómo se atiende: </span>
        {MODE_TEXT[view.mode]}
        {view.mode === "equipo" ? ` (${view.peopleCount} ${view.peopleCount === 1 ? "persona" : "personas"})` : ""}
      </p>

      {view.mode === "equipo" && (
        <div className="space-y-2 rounded-md border bg-background p-3">
          <h5 className="text-sm font-semibold uppercase">Próximos huecos disponibles · esta semana</h5>
          {view.nextSlots.length === 0 ? (
            <p className="text-xs text-muted-foreground">Sin huecos en los próximos 7 días.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {Object.entries(
                view.nextSlots.reduce<Record<string, string[]>>((acc, sl) => {
                  (acc[sl.day] ??= []).push(sl.time);
                  return acc;
                }, {})
              ).map(([day, times]) => (
                <li key={day} className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-3 py-2">
                  <span className="w-44 shrink-0 text-sm font-medium capitalize">{dayTitle(day)}</span>
                  <span className="flex flex-1 flex-wrap gap-1.5">
                    {times.map((t) => (
                      <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">
                        {t}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="space-y-2 rounded-md border bg-background p-3">
        <h5 className="text-sm font-semibold uppercase">Días cerrados, mantenimiento y eventos privados</h5>
        {view.blocks.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin cierres: el lugar abre según su horario de apertura.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {view.blocks.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span>
                  {b.label}
                  {b.notes ? <span className="text-text-3"> · {b.notes}</span> : null}
                </span>
                <button type="button" aria-label="Quitar cierre" className="text-text-3 hover:text-destructive" onClick={() => void removeBlock(b.id)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 pt-1">
          <div>
            <Label htmlFor={`lbf-${locationId}`} className="text-xs">Desde</Label>
            <Input id={`lbf-${locationId}`} type="date" value={blk.fromDay} onChange={(e) => setBlk({ ...blk, fromDay: e.target.value, toDay: blk.toDay || e.target.value })} className="h-9 w-44" />
          </div>
          <div>
            <Label htmlFor={`lbt-${locationId}`} className="text-xs">Hasta (incluido)</Label>
            <Input id={`lbt-${locationId}`} type="date" value={blk.toDay} onChange={(e) => setBlk({ ...blk, toDay: e.target.value })} className="h-9 w-44" />
          </div>
          <label className="flex h-9 items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={blk.allDay} onChange={(e) => setBlk({ ...blk, allDay: e.target.checked })} />
            Todo el día
          </label>
          {!blk.allDay && (
            <>
              <Input aria-label="Hora de inicio del cierre" type="time" value={blk.startTime} onChange={(e) => setBlk({ ...blk, startTime: e.target.value })} className="h-9 w-36" />
              <Input aria-label="Hora de fin del cierre" type="time" value={blk.endTime} onChange={(e) => setBlk({ ...blk, endTime: e.target.value })} className="h-9 w-36" />
            </>
          )}
          <Input aria-label="Motivo del cierre" placeholder="Motivo (opcional)" maxLength={200} value={blk.notes} onChange={(e) => setBlk({ ...blk, notes: e.target.value })} className="h-9 w-56" />
          <Button type="button" size="sm" variant="outline" onClick={() => void addBlock()}>
            Cerrar
          </Button>
        </div>
        {msg && (
          <p role="status" className="text-xs text-muted-foreground">
            {msg}
          </p>
        )}
      </div>

      <div className="space-y-2 rounded-md border bg-background p-3">
        <h5 className="text-sm font-semibold uppercase">Próximas citas y reservas en este lugar</h5>
        {view.upcoming.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nada agendado por ahora.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {view.upcoming.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-x-4 px-3 py-2 text-sm">
                <span className="font-medium">{u.label}</span>
                <span className="text-text-3">
                  {u.contactName ?? "Sin nombre"} · {u.minutes} min
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
