"use client";

import { useCallback, useEffect, useState } from "react";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { Plus, Trash2 } from "lucide-react";
import { GoogleCalendarCard } from "@/components/settings/google-calendar-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  applyBreak,
  DAY_KEYS,
  DAY_LABEL,
  validateHours,
  type WeeklyHours,
} from "@/lib/pro-agenda";
import { cn } from "@/lib/utils";

type Conflict = { id: string; contactName: string | null; startUtc: string; label: string };

type View = {
  professional: {
    id: string;
    name: string;
    locationId: string | null;
    /** Lugares de su ubicación que puede usar (sillón 1, 2…); null = cualquiera. */
    placeNumbers: number[] | null;
    weeklyHours: WeeklyHours | null;
    active: boolean;
    bufferMinutes: number | null;
    minNoticeMinutes: number | null;
    maxDaysAhead: number | null;
  };
  businessRules: { bufferMinutes: number; minNoticeMinutes: number; maxDaysAhead: number };
  timezone: string;
  effective: { hours: WeeklyHours; source: "propio" | "ubicación" | "general" };
  generalHours: WeeklyHours;
  locations: { id: string; name: string; maxConcurrent: number | null }[];
  services: { id: string; name: string; attends: boolean }[];
  blocks: { id: string; startUtc: string; endUtc: string; notes: string | null; label: string }[];
  nextSlots: { startUtc: string; label: string; day: string; time: string }[];
  canEdit: boolean;
};

type NoticeUnit = "min" | "h" | "d";
const NOTICE_MINUTES: Record<NoticeUnit, number> = { min: 1, h: 60, d: 1440 };
const NOTICE_LABEL: Record<NoticeUnit, string> = { min: "minutos", h: "horas", d: "días" };

/** 1440 → 1 día, 120 → 2 horas, 45 → 45 minutos. */
function splitNotice(total: number): { amount: number; unit: NoticeUnit } {
  const unit: NoticeUnit = total > 0 && total % 1440 === 0 ? "d" : total > 0 && total % 60 === 0 ? "h" : "min";
  return { amount: total / NOTICE_MINUTES[unit], unit };
}

const clone = (h: WeeklyHours): WeeklyHours => JSON.parse(JSON.stringify(h)) as WeeklyHours;

/** «lunes, 12 de octubre» a partir de un día ISO (YYYY-MM-DD) ya calculado en la zona del negocio. */
function dayTitle(dayIso: string): string {
  const d = new Date(`${dayIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dayIso;
  return d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
}

/**
 * «Agenda y horario» dentro del perfil de una persona. Lee y escribe los MISMOS
 * datos que Ajustes → Agenda (horario semanal, ubicación, servicios y
 * bloqueos), por eso las dos pantallas siempre coinciden. Una edición que deja
 * citas fuera de horario avisa con la lista y pide confirmar: nunca las borra.
 */
export function ProAgendaPanel({ userId, onChanged }: { userId: string; onChanged?: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hours, setHours] = useState<WeeklyHours>({});
  const [locationId, setLocationId] = useState<string>("");
  const [placeNumbers, setPlaceNumbers] = useState<number[]>([]);
  const [active, setActive] = useState(true);
  // Reglas de citas de la persona (descanso, aviso mínimo, hasta cuándo): arrancan con lo que ya tenía o, si nunca las tocó, con los valores iniciales del negocio.
  const [buffer, setBuffer] = useState(0);
  const [notice, setNotice] = useState<{ amount: number; unit: NoticeUnit }>({ amount: 0, unit: "h" });
  const [daysAhead, setDaysAhead] = useState(365);
  const [brk, setBrk] = useState({ start: "14:00", end: "15:00" });
  const [msg, setMsg] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<{
    message: string;
    list: Conflict[];
    retry: () => void;
    /** Deja las cosas como estaban (los ajustes vuelven a lo guardado). */
    discard: () => void;
  } | null>(null);
  // Cada carga desde el servidor es una nueva línea base del autoguardado.
  const [resetKey, setResetKey] = useState(0);
  const [blk, setBlk] = useState({ fromDay: "", toDay: "", allDay: true, startTime: "09:00", endTime: "18:00", notes: "" });

  const load = useCallback(async () => {
    const res = await fetch(`/api/team/agenda/${userId}`).catch(() => null);
    if (!res?.ok) {
      setError("No se pudo cargar la agenda");
      return;
    }
    const v = (await res.json()) as View;
    setView(v);
    setHours(clone(v.professional.weeklyHours ?? v.effective.hours));
    setLocationId(v.professional.locationId ?? "");
    setPlaceNumbers(v.professional.placeNumbers ?? []);
    setActive(v.professional.active);
    const p = v.professional;
    setBuffer(p.bufferMinutes ?? v.businessRules.bufferMinutes);
    setNotice(splitNotice(p.minNoticeMinutes ?? v.businessRules.minNoticeMinutes));
    setDaysAhead(p.maxDaysAhead ?? v.businessRules.maxDaysAhead);
    setResetKey((k) => k + 1);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Autoguardado de los ajustes de la agenda. Un cambio que dejaría citas fuera de horario NO se aplica solo: pide
  // confirmar (o deshacer) abajo, igual que antes.
  const { status, retry } = useAutosave({
    value: { hours, locationId, placeNumbers, active, buffer, notice, daysAhead },
    ready: view !== null && view.canEdit,
    resetKey,
    delay: 1200,
    save: (v) => persist(v, false),
  });

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!view) return <p className="text-xs text-muted-foreground">Cargando agenda…</p>;
  const canEdit = view.canEdit;

  type Draft = {
    hours: WeeklyHours;
    locationId: string;
    placeNumbers: number[];
    active: boolean;
    buffer: number;
    notice: { amount: number; unit: NoticeUnit };
    daysAhead: number;
  };

  /** Solo refresca la vista (próximos huecos, bloqueos) sin tocar lo que la persona está editando. */
  async function refreshView() {
    const res = await fetch(`/api/team/agenda/${userId}`).catch(() => null);
    if (res?.ok) setView((await res.json()) as View);
  }

  async function persist(v: Draft, confirm: boolean): Promise<boolean> {
    const problem = validateHours(v.hours);
    if (problem) {
      // No se guarda un horario inválido; se avisa y se vuelve a intentar con la siguiente edición.
      setMsg(problem);
      return true;
    }
    setMsg(null);
    const res = await fetch(`/api/team/agenda/${userId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        weeklyHours: v.hours,
        locationId: v.locationId || null,
        placeNumbers: v.placeNumbers.length > 0 ? v.placeNumbers : null,
        active: v.active,
        bufferMinutes: Math.max(0, Math.round(v.buffer || 0)),
        minNoticeMinutes: Math.max(0, Math.round((v.notice.amount || 0) * NOTICE_MINUTES[v.notice.unit])),
        maxDaysAhead: Math.max(1, Math.round(v.daysAhead || 1)),
        confirm,
      }),
    }).catch(() => null);
    const b = await res?.json().catch(() => null);
    if (res?.status === 409 && b?.error?.code === "booking_conflicts") {
      setConflicts({
        message: b.error.message,
        list: b.conflicts,
        retry: () => {
          void persist(v, true).then((ok) => ok && setConflicts(null));
        },
        discard: () => {
          setConflicts(null);
          void load();
        },
      });
      return true;
    }
    if (!res?.ok) {
      setMsg(b?.error?.message ?? "No se pudo guardar");
      return false;
    }
    setConflicts(null);
    onChanged?.();
    void refreshView();
    return true;
  }

  async function addBlock(confirm = false) {
    setMsg(null);
    if (!blk.fromDay || !blk.toDay) return setMsg("Elige el primer y el último día");
    const res = await fetch(`/api/team/agenda/${userId}/blocks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fromDay: blk.fromDay,
        toDay: blk.toDay,
        ...(blk.allDay ? {} : { startTime: blk.startTime, endTime: blk.endTime }),
        notes: blk.notes || null,
        confirm,
      }),
    }).catch(() => null);
    const b = await res?.json().catch(() => null);
    if (res?.status === 409 && b?.error?.code === "booking_conflicts") {
      setConflicts({
        message: b.error.message,
        list: b.conflicts,
        retry: () => void addBlock(true),
        discard: () => setConflicts(null),
      });
      return;
    }
    if (!res?.ok) return setMsg(b?.error?.message ?? "No se pudo bloquear");
    setConflicts(null);
    setBlk({ ...blk, fromDay: "", toDay: "", notes: "" });
    setMsg("Bloqueo agregado");
    await refreshView();
    onChanged?.();
  }

  async function removeBlock(id: string) {
    const res = await fetch(`/api/team/agenda/${userId}/blocks/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) await refreshView();
  }

  const setInterval_ = (d: (typeof DAY_KEYS)[number], i: number, patch: Partial<{ start: string; end: string }>) =>
    setHours((h) => ({ ...h, [d]: (h[d] ?? []).map((iv, j) => (j === i ? { ...iv, ...patch } : iv)) }));
  const toggleDay = (d: (typeof DAY_KEYS)[number]) =>
    setHours((h) => ({ ...h, [d]: (h[d] ?? []).length ? [] : [{ start: "09:00", end: "18:00" }] }));
  const addInterval = (d: (typeof DAY_KEYS)[number]) =>
    setHours((h) => {
      const list = h[d] ?? [];
      const last = list[list.length - 1];
      return { ...h, [d]: [...list, { start: last ? last.end : "09:00", end: "18:00" }] };
    });
  const removeInterval = (d: (typeof DAY_KEYS)[number], i: number) =>
    setHours((h) => ({ ...h, [d]: (h[d] ?? []).filter((_, j) => j !== i) }));

  return (
    <section aria-label="Agenda y horario" className="space-y-4">
      <div className="space-y-1 rounded-md border p-3">
        <h5 className="text-sm font-semibold uppercase">¿Atiendes citas?</h5>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" disabled={!canEdit} checked={active} onChange={(e) => setActive(e.target.checked)} />
          Sí, se pueden agendar citas conmigo
        </label>
        <p className="text-xs text-muted-foreground">
          Si lo apagas, nadie puede agendar contigo (ni el agente ni el equipo). Las citas que ya tienes se conservan.
        </p>
      </div>

      <div className="space-y-3 rounded-md border p-3">
        <h5 className="text-sm font-semibold uppercase">Tu horario</h5>
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">
              Abre o cierra cada día. Para una comida o descanso deja un hueco entre dos tramos.
            </p>
            {DAY_KEYS.map((d) => {
              const list = hours[d] ?? [];
              return (
                <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggleDay(d)}
                    className={cn(
                      "w-24 rounded-sm px-2 py-1 text-left text-sm font-medium",
                      list.length ? "bg-brand-tint text-brand-text" : "text-text-3 hover:bg-accent"
                    )}
                  >
                    {DAY_LABEL[d]}
                  </button>
                  {list.length === 0 && <span className="text-sm text-text-3">Descanso</span>}
                  {list.map((iv, i) => (
                    <span key={i} className="mr-3 flex items-center gap-2">
                      <Input aria-label={`${DAY_LABEL[d]} apertura ${i + 1}`} type="time" disabled={!canEdit} value={iv.start} onChange={(e) => setInterval_(d, i, { start: e.target.value })} className="h-9 w-36" />
                      <span className="text-text-3">a</span>
                      <Input aria-label={`${DAY_LABEL[d]} cierre ${i + 1}`} type="time" disabled={!canEdit} value={iv.end} onChange={(e) => setInterval_(d, i, { end: e.target.value })} className="h-9 w-36" />
                      {canEdit && (
                        <button type="button" aria-label={`Quitar tramo ${i + 1} de ${DAY_LABEL[d]}`} className="text-text-3 hover:text-destructive" onClick={() => removeInterval(d, i)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  ))}
                  {canEdit && list.length > 0 && (
                    <button type="button" aria-label={`Agregar tramo a ${DAY_LABEL[d]}`} className="text-text-3 hover:text-brand-text" onClick={() => addInterval(d)}>
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
            {canEdit && (
              <div className="mt-2 flex flex-wrap items-end gap-3 rounded-md bg-muted/40 p-3">
                <div>
                  <Label htmlFor="brk-s" className="text-xs">Descanso o comida, de</Label>
                  <Input id="brk-s" type="time" value={brk.start} onChange={(e) => setBrk({ ...brk, start: e.target.value })} className="h-9 w-36" />
                </div>
                <div>
                  <Label htmlFor="brk-e" className="text-xs">a</Label>
                  <Input id="brk-e" type="time" value={brk.end} onChange={(e) => setBrk({ ...brk, end: e.target.value })} className="h-9 w-36" />
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => setHours((h) => applyBreak(h, brk))}>
                  Aplicar a los días abiertos
                </Button>
              </div>
            )}
          </div>
      </div>

      <div className="space-y-3 rounded-md border p-3">
        <h5 className="text-sm font-semibold uppercase">Cómo se generan tus huecos</h5>
        <p className="text-xs text-muted-foreground">
          Solo aplican a tus citas; las de los demás no cambian. La duración de cada cita sale del Catálogo.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor={`buf-${userId}`}>Descanso entre citas (min)</Label>
              <Input id={`buf-${userId}`} type="number" min={0} max={120} disabled={!canEdit} value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} />
              <p className="text-xs text-muted-foreground">Tiempo libre que se deja después de cada cita antes de ofrecer la siguiente.</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`not-${userId}`}>Aviso mínimo para agendar</Label>
              <div className="flex gap-2">
                <Input id={`not-${userId}`} type="number" min={0} disabled={!canEdit} value={notice.amount} onChange={(e) => setNotice({ ...notice, amount: Number(e.target.value) })} />
                <select
                  aria-label="Unidad del aviso mínimo"
                  disabled={!canEdit}
                  className="h-9 rounded-md border border-border-strong bg-background px-2 text-sm"
                  value={notice.unit}
                  onChange={(e) => setNotice({ ...notice, unit: e.target.value as NoticeUnit })}
                >
                  {(Object.keys(NOTICE_LABEL) as NoticeUnit[]).map((u) => (
                    <option key={u} value={u}>
                      {NOTICE_LABEL[u]}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-muted-foreground">Con 0 pueden reservar para dentro de unos minutos; con 2 horas, tu primer hueco será 2 horas después de ahora.</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`ahead-${userId}`}>Qué tan lejos pueden agendar (días)</Label>
              <Input id={`ahead-${userId}`} type="number" min={1} max={365} disabled={!canEdit} value={daysAhead} onChange={(e) => setDaysAhead(Number(e.target.value))} />
              <p className="text-xs text-muted-foreground">Hasta 365 días (~1 año). No se podrá elegir un horario más allá de este límite.</p>
            </div>
          </div>
      </div>

      <div className="space-y-3 rounded-md border p-3">
        <h5 className="text-sm font-semibold uppercase">Dónde y qué atiendes</h5>
        <div className="space-y-1">
          <Label htmlFor={`loc-${userId}`}>Ubicación</Label>
          {view.locations.length > 0 ? (
            <select
              id={`loc-${userId}`}
              disabled={!canEdit}
              className="h-9 w-full max-w-sm rounded-md border border-border-strong bg-background px-2 text-sm"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              <option value="">Sin ubicación</option>
              {view.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-muted-foreground">
              Aún no hay ubicaciones dadas de alta. Se crean en{" "}
              <a href="/equipo/miembros" className="text-brand-text hover:underline">
                Equipo → Miembros
              </a>
              .
            </p>
          )}
        </div>
        {(() => {
          const loc = view.locations.find((l) => l.id === locationId);
          const n = loc?.maxConcurrent ?? 0;
          if (!loc || n < 2) return null;
          return (
            <div className="space-y-1">
              <p className="text-sm font-medium">Lugares que usa en {loc.name}</p>
              <div className="flex flex-wrap gap-3">
                {Array.from({ length: n }, (_, i) => i + 1).map((k) => (
                  <label key={k} className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      disabled={!canEdit}
                      checked={placeNumbers.includes(k)}
                      onChange={(e) =>
                        setPlaceNumbers((prev) =>
                          e.target.checked ? [...prev, k].sort((a, b) => a - b) : prev.filter((x) => x !== k)
                        )
                      }
                    />
                    Lugar {k}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Sin marcar ninguno puede usar cualquiera. Solo se le ofrecen horas en las que su cita cabe en alguno de los
                lugares marcados, aunque otro esté libre.
              </p>
            </div>
          );
        })()}
        <div className="space-y-1">
          <p className="text-sm font-medium">Servicios que atiende</p>
          {view.services.length > 0 ? (
            <p className="text-sm">
              {view.services.filter((s) => s.attends).map((s) => s.name).join(", ") || "ninguno"}
              <span className="block text-xs text-muted-foreground">
                Se asignan en el{" "}
                <a href="/negocio/catalogo" className="text-brand-text hover:underline">
                  Catálogo
                </a>{" "}
                (campo «Lo atienden» de cada servicio).
              </span>
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Aún no hay servicios que se agenden con cita. En el{" "}
              <a href="/negocio/catalogo" className="text-brand-text hover:underline">
                Catálogo
              </a>
              , activa «Se agenda con cita» en un artículo y aparecerá aquí.
            </p>
          )}
        </div>
      </div>

      <GoogleCalendarCard kind="pro" id={userId} />

      <div className="space-y-3 rounded-md border p-3">
        <h5 className="text-sm font-semibold uppercase">Días bloqueados, vacaciones y excepciones</h5>
        {view.blocks.length === 0 && <p className="text-xs text-muted-foreground">Sin bloqueos próximos.</p>}
        <ul className="space-y-1">
          {view.blocks.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-sm">
              <span>
                {b.label}
                {b.notes ? <span className="text-muted-foreground"> · {b.notes}</span> : null}
              </span>
              {canEdit && (
                <button type="button" aria-label="Quitar bloqueo" className="text-text-3 hover:text-destructive" onClick={() => void removeBlock(b.id)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3 pt-1">
            <div>
              <Label htmlFor={`bf-${userId}`} className="text-xs">Desde</Label>
              <Input id={`bf-${userId}`} type="date" value={blk.fromDay} onChange={(e) => setBlk({ ...blk, fromDay: e.target.value, toDay: blk.toDay || e.target.value })} className="h-9 w-44" />
            </div>
            <div>
              <Label htmlFor={`bt-${userId}`} className="text-xs">Hasta (incluido)</Label>
              <Input id={`bt-${userId}`} type="date" value={blk.toDay} onChange={(e) => setBlk({ ...blk, toDay: e.target.value })} className="h-9 w-44" />
            </div>
            <label className="flex h-9 items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={blk.allDay} onChange={(e) => setBlk({ ...blk, allDay: e.target.checked })} />
              Todo el día
            </label>
            {!blk.allDay && (
              <>
                <Input aria-label="Hora de inicio del bloqueo" type="time" value={blk.startTime} onChange={(e) => setBlk({ ...blk, startTime: e.target.value })} className="h-9 w-36" />
                <Input aria-label="Hora de fin del bloqueo" type="time" value={blk.endTime} onChange={(e) => setBlk({ ...blk, endTime: e.target.value })} className="h-9 w-36" />
              </>
            )}
            <Input aria-label="Motivo del bloqueo" placeholder="Motivo (opcional)" maxLength={200} value={blk.notes} onChange={(e) => setBlk({ ...blk, notes: e.target.value })} className="h-9 w-56" />
            <Button type="button" size="sm" variant="outline" onClick={() => void addBlock()}>
              Bloquear
            </Button>
          </div>
        )}
      </div>

      {conflicts && (
        <div role="alert" className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p>{conflicts.message}</p>
          <ul className="list-disc pl-5 text-xs">
            {conflicts.list.slice(0, 10).map((c) => (
              <li key={c.id}>
                {c.label}
                {c.contactName ? ` — ${c.contactName}` : ""}
              </li>
            ))}
            {conflicts.list.length > 10 && <li>…y {conflicts.list.length - 10} más</li>}
          </ul>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => conflicts.retry()}>
              Guardar de todos modos
            </Button>
            <Button size="sm" variant="outline" onClick={() => conflicts.discard()}>
              Deshacer el cambio
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2 rounded-md border p-3">
        <h5 className="text-sm font-semibold uppercase">Próximos huecos disponibles · esta semana</h5>
        {view.nextSlots.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {!view.professional.active
              ? "No atiendes citas: apaga o enciende «¿Atiendes citas?» arriba."
              : Object.values(hours).every((l) => l.length === 0)
                ? "Aún no tienes horario: abre al menos un día arriba."
                : "Sin huecos en los próximos 7 días."}
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {Object.entries(
              view.nextSlots.reduce<Record<string, string[]>>((acc, s) => {
                (acc[s.day] ??= []).push(s.time);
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

      {canEdit && (
        <div className="flex min-h-5 items-center gap-3">
          <SaveIndicator status={status} onRetry={retry} />
          {msg && (
            <span role="status" className="text-xs text-muted-foreground">
              {msg}
            </span>
          )}
        </div>
      )}
      {!canEdit && <p className="text-xs text-muted-foreground">Solo puedes ver esta agenda; la edita su dueño o un administrador.</p>}
    </section>
  );
}
