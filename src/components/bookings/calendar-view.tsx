"use client";

import { partyMinutes } from "@/lib/agenda-party";
import { isInProgress, isPendingResolution, liveFirst } from "@/lib/booking-now";
import { useNowMs } from "@/components/use-now";
import { createContext, Fragment, useContext, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { restAfter } from "@/lib/calendar-rest";
import { cn } from "@/lib/utils";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { ChangeNoticeFields, changePayload, EMPTY_CHANGE, type ChangeExtras } from "@/components/bookings/change-notice-fields";

/** Calendario de citas: Mes / Semana / Día, con filtro y columnas por profesional. */

type CalBooking = {
  id: string;
  kind: "session" | "block";
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  scheduledAtUtc: string;
  durationMinutes: number;
  dayKey: string;
  startMinutes: number;
  time: string;
  contact: { id: string; name: string } | null;
  /** Conversación de la que nació la cita (si la hay): para saltar a ella desde el detalle. */
  conversationId?: string | null;
  serviceName: string | null;
  professional: { id: string; name: string } | null;
  /** Reserva de un LUGAR (salón, sala…). */
  location: { id: string; name: string } | null;
  meetingLink: string | null;
  notes: string | null;
  /** Personas que van (quien agenda cuenta como 1) y sus nombres. */
  partySize?: number;
  companions?: string | null;
  isTest: boolean;
};

type CalInterval = { start: string; end: string };
type CalWeeklyHours = Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", CalInterval[]>>;

/** `workingHours`: las horas en que atiende; el calendario las sombrea como «región activa». */
export type CalProfessional = { id: string; name: string; workingHours?: CalWeeklyHours; /** Descanso entre citas (min) que se aplica a esta persona. */ restMinutes?: number };

/** Horario extra de una fecha: se suma al semanal de la persona o el lugar (ambos null = todo el negocio). */
export type CalExtraHour = {
  id: string;
  day: string;
  start: string;
  end: string;
  professionalId: string | null;
  locationId: string | null;
  notes: string | null;
};

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;


/** Lugar que se reserva directamente (salón, sala…). */
export type CalPlace = { id: string; name: string; rentalMinutes: number[]; hourlyPriceCents: number | null; priceCurrency: string };

type CalMode = "mes" | "semana" | "dia";

/** Ajustes opcionales del seguimiento de citas por resolver (Ajustes → Agenda); todo apagado por defecto. */
type CalFlags = { closeFlow: boolean; pendingHighlight: boolean };
const NO_FLAGS: CalFlags = { closeFlow: false, pendingHighlight: false };
/** Contexto en vez de props: la cuadrícula y las fichas están varios niveles abajo y todas leen lo mismo. */
const CalendarFlagsContext = createContext<CalFlags>(NO_FLAGS);

export type CreatePayload =
  | {
      kind: "block";
      day: string;
      time: string;
      /** Por horas. En `allDay` no se manda: ocupa los días completos. */
      durationMinutes?: number;
      /** Días completos: de `day` a `endDay` (inclusive). */
      allDay?: boolean;
      endDay?: string;
      notes: string;
      locationId?: string | null;
      /** Bloquea solo a esta persona. */
      professionalId?: string | null;
    }
  | {
      /** Abrir horario extra (se suma al semanal) de una persona, un lugar o todo el negocio. */
      kind: "open";
      day: string;
      endDay?: string;
      startTime: string;
      endTime: string;
      professionalId?: string | null;
      locationId?: string | null;
      notes: string;
    }
  | {
      kind: "session";
      day: string;
      time: string;
      /** Contacto existente; o `newContact` para agendar a alguien que no está en el CRM. */
      contactId?: string;
      newContact?: { name: string; phone?: string };
      professionalId: string | null;
      serviceId: string | null;
      notes: string;
      /** Personas que van en la cita y sus nombres (solo citas con una persona). */
      partySize?: number;
      companions?: string;
      /** Reservar un LUGAR en vez de a una persona. */
      locationId?: string | null;
      durationMinutes?: number | null;
    };

const PALETTE = [
  "#0d5bff",
  "#16a34a",
  "#d97706",
  "#9333ea",
  "#db2777",
  "#0891b2",
  "#65a30d",
  "#dc2626",
];
const NO_PRO = "__none__";
const HOUR_PX = 48;
/** Franjas del descanso entre citas: rayas diagonales suaves, que no compiten con las citas. */
const REST_STRIPES =
  "repeating-linear-gradient(135deg, color-mix(in srgb, var(--text) 16%, transparent) 0 4px, color-mix(in srgb, var(--text) 5%, transparent) 4px 8px)";
// Tailwind no aplica opacidad a colores con var(): se mezcla con el acento.
// Líneas de la cuadrícula: el borde por defecto era casi invisible sobre el fondo.
const GRID_LINE = "color-mix(in srgb, var(--text) 24%, transparent)";
const GRID_LINE_SOFT = "color-mix(in srgb, var(--text) 12%, transparent)";
const TODAY_TINT = "color-mix(in srgb, var(--accent) 8%, transparent)";
/** Franjas en que atiende quien se está viendo: un tono suave para distinguir la región activa. */
const activeTint = (color: string) => `color-mix(in srgb, ${color} 10%, transparent)`;
const TODAY_TINT_STRONG = "color-mix(in srgb, var(--accent) 16%, transparent)";
/** Resaltado de lo que está bajo el ratón: relleno, borde y encabezado de la columna. */
const HOVER_FILL = "color-mix(in srgb, var(--accent) 18%, transparent)";
const HOVER_EDGE = "color-mix(in srgb, var(--accent) 65%, transparent)";
const HOVER_HEAD = "color-mix(in srgb, var(--accent) 12%, transparent)";
/** Alto (en minutos) de la franja que marca dónde caería la cita al hacer clic. */
const HOVER_MINUTES = 30;
const WEEKDAYS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const STATUS_LABEL: Record<CalBooking["status"], string> = {
  agendada: "Agendada",
  realizada: "Realizada",
  no_show: "No asistió",
  cancelada: "Cancelada",
};

const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const hm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

/** "HH:MM" → minutos desde la medianoche (NaN si no es una hora). */
const toMin = (t: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.NaN;
};
/** Suma días a "YYYY-MM-DD" sin zonas horarias. */
const isoPlus = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
/** Último día del mes de "YYYY-MM-DD". */
const endOfMonth = (day: string) => {
  const [y, m] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
/** "45 min", "1 h", "1 h 30 min". */
const durLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`);

function nextLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d);
  return `${WEEKDAYS[(dt.getDay() + 6) % 7]} ${d} ${MONTHS[m - 1]?.slice(0, 3)} ${y}`;
}

export function CalendarView({
  bookings,
  professionals,
  places = [],
  busy,
  onAct,
  onOpenList,
  onMove,
  onCreate,
  flags = NO_FLAGS,
  onResolve,
  extraHours = [],
  onRemoveExtra,
  leading,
  defaultRestMinutes = 0,
}: {
  /** Se pinta al inicio de la barra, antes de «Hoy» (p. ej. el selector Calendario/Lista). */
  leading?: React.ReactNode;
  bookings: CalBooking[];
  professionals: CalProfessional[];
  /** Descanso general del negocio (min): el de las citas sin persona asignada. */
  defaultRestMinutes?: number;
  places?: CalPlace[];
  /** Horario extra por fecha (se pinta en verde y se puede quitar). */
  extraHours?: CalExtraHour[];
  onRemoveExtra?: (id: string) => Promise<string | null>;
  busy: string | null;
  onAct: (id: string, body: unknown) => void;
  onOpenList: () => void;
  /** Reprograma a otro día/hora de pared; devuelve un mensaje si falló. */
  onMove: (id: string, day: string, time: string) => Promise<string | null>;
  /** Crea una cita o un bloqueo; devuelve un mensaje si falló. */
  onCreate: (payload: CreatePayload) => Promise<string | null>;
  /** Seguimiento de citas por resolver (opcional, apagado por defecto). */
  flags?: CalFlags;
  /** Con `flags.closeFlow`: abre la ventana de «se realizó» (cobro y cliente) en vez de marcar directo. */
  onResolve?: (id: string) => void;
}) {
  const [mode, setMode] = useState<CalMode>("semana");
  const [cursor, setCursor] = useState(() => new Date(new Date().setHours(12, 0, 0, 0)));
  const [pro, setPro] = useState<string>("todos");
  const [showCancelled, setShowCancelled] = useState(false);
  const [selected, setSelected] = useState<CalBooking | null>(null);
  const [creating, setCreating] = useState<{ day: string; time: string; proId: string | null; placeId?: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function move(id: string, day: string, time: string) {
    const b = bookings.find((x) => x.id === id);
    if (!b || (b.dayKey === day && b.time === time)) return;
    // Arrastrar es fácil de hacer sin querer: se pide confirmar antes de mover la cita.
    const who = b.kind === "block" ? "el bloqueo" : `la cita${b.contact?.name ? ` de ${b.contact.name}` : ""}`;
    if (!await confirmDialog(`¿Mover ${who} al ${day} a las ${time}?`)) return;
    setNotice(null);
    const err = await onMove(id, day, time);
    if (err) setNotice(err);
  }

  const todayKey = keyOf(new Date());

  // Profesionales conocidos: los de la agenda + los que aparezcan en citas.
  const pros = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of professionals) map.set(p.id, p.name);
    for (const b of bookings)
      if (b.professional) map.set(b.professional.id, b.professional.name);
    return [...map].map(([id, name], i) => ({
      id,
      name,
      color: PALETTE[i % PALETTE.length] as string,
    }));
  }, [professionals, bookings]);

  // Lugares conocidos: los que se reservan + los que aparezcan en reservas (cada uno su color, después de las personas).
  const placeList = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of places) map.set(l.id, l.name);
    for (const b of bookings) if (b.location) map.set(b.location.id, b.location.name);
    return [...map].map(([id, name], i) => ({ id, name, color: PALETTE[(pros.length + i) % PALETTE.length] as string }));
  }, [places, bookings, pros.length]);

  // Horas en que atiende quien se ve en esa columna: la persona de la columna, la elegida en el filtro,
  // o, con «Todos», cualquiera del equipo. Lugares y «sin asignar» no tienen región activa.
  const hoursFor = (colPro: string | null, day: Date): (CalInterval & { color: string })[] => {
    const key = DAY_KEYS[day.getDay()] as (typeof DAY_KEYS)[number];
    const target = colPro ?? (pro === "todos" ? null : pro);
    if (target === NO_PRO || (target && target.startsWith("loc:"))) return [];
    const list = target ? pros.filter((p) => p.id === target) : pros;
    // Una persona (la elegida o la de su columna) sombrea con SU color; con «Todos» en una sola
    // columna por día se une el horario de todo el equipo y se pinta con el color de la marca.
    if (target) {
      return list.flatMap((p) =>
        (professionals.find((x) => x.id === p.id)?.workingHours?.[key] ?? []).map((iv) => ({ ...iv, color: p.color }))
      );
    }
    const spans = list
      .flatMap((p) => professionals.find((x) => x.id === p.id)?.workingHours?.[key] ?? [])
      .map((iv) => [toMin(iv.start), toMin(iv.end)] as [number, number])
      .filter(([a, z]) => !Number.isNaN(a) && !Number.isNaN(z) && z > a)
      .sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const [a, z] of spans) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], z);
      else merged.push([a, z]);
    }
    return merged.map(([a, z]) => ({ start: hm(a), end: hm(z), color: "var(--accent)" }));
  };

  // Horario extra de ese día que aplica a la columna (o al filtro): el de la persona o el lugar y el de todo el negocio.
  const extraFor = (colPro: string | null, day: Date): CalExtraHour[] => {
    const k = keyOf(day);
    const target = colPro ?? (pro === "todos" ? null : pro);
    return extraHours.filter((r) => {
      if (r.day !== k) return false;
      const general = !r.professionalId && !r.locationId;
      if (target === null) return true;
      if (target === NO_PRO) return general;
      if (target.startsWith("loc:")) return r.locationId === target.slice(4);
      return general || r.professionalId === target;
    });
  };

  const colorOf = (b: CalBooking) =>
    (b.location ? placeList.find((l) => l.id === b.location?.id)?.color : undefined) ??
    pros.find((p) => p.id === b.professional?.id)?.color ??
    "#64748b";

  const visible = useMemo(
    () =>
      bookings.filter((b) => {
        if (!showCancelled && b.status === "cancelada") return false;
        if (pro === "todos") return true;
        if (pro === NO_PRO) return !b.professional && !b.location;
        if (pro.startsWith("loc:")) return b.location?.id === pro.slice(4) || (b.kind === "block" && !b.professional && !b.location);
        return b.professional?.id === pro || (b.kind === "block" && !b.professional && !b.location);
      }),
    [bookings, pro, showCancelled]
  );

  const byDay = useMemo(() => {
    const m = new Map<string, CalBooking[]>();
    for (const b of visible) {
      const arr = m.get(b.dayKey) ?? [];
      arr.push(b);
      m.set(b.dayKey, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.startMinutes - b.startMinutes);
    return m;
  }, [visible]);

  function shift(dir: -1 | 1) {
    setCursor((c) => {
      if (mode === "dia") return addDays(c, dir);
      if (mode === "semana") return addDays(c, 7 * dir);
      return new Date(c.getFullYear(), c.getMonth() + dir, 1, 12);
    });
  }

  const title = useMemo(() => {
    if (mode === "mes") return `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`;
    if (mode === "dia")
      return `${WEEKDAYS[(cursor.getDay() + 6) % 7]} ${cursor.getDate()} de ${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`;
    const a = mondayOf(cursor);
    const b = addDays(a, 6);
    return a.getMonth() === b.getMonth()
      ? `${a.getDate()}–${b.getDate()} de ${MONTHS[a.getMonth()]} ${b.getFullYear()}`
      : `${a.getDate()} ${MONTHS[a.getMonth()]?.slice(0, 3)} – ${b.getDate()} ${MONTHS[b.getMonth()]?.slice(0, 3)} ${b.getFullYear()}`;
  }, [mode, cursor]);

  function pick(b: CalBooking) {
    setSelected(b);
  }

  // Próxima cita fuera de lo que se ve: evita la sensación de "está en la lista
  // pero no en el calendario" cuando cae en otra semana o mes.
  const offscreenNext = useMemo(() => {
    const inView = (k: string) =>
      mode === "mes"
        ? k.slice(0, 7) === keyOf(cursor).slice(0, 7)
        : mode === "dia"
          ? k === keyOf(cursor)
          : Array.from({ length: 7 }, (_, i) => keyOf(addDays(mondayOf(cursor), i))).includes(k);
    const upcoming = visible
      .filter((b) => b.kind === "session" && b.status === "agendada" && b.dayKey >= todayKey)
      .sort((a, b) => a.scheduledAtUtc.localeCompare(b.scheduledAtUtc));
    if (upcoming.some((b) => inView(b.dayKey))) return null;
    return upcoming[0] ?? null;
  }, [visible, mode, cursor, todayKey]);

  return (
    <CalendarFlagsContext.Provider value={flags}>
    <div className="space-y-3">
      {/* Barra: navegación + vistas */}
      <div className="flex flex-wrap items-center gap-2">
        {leading}
        <Button size="sm" variant="secondary" onClick={() => setCursor(new Date(new Date().setHours(12, 0, 0, 0)))}>
          Hoy
        </Button>
        <Button size="sm" variant="ghost" aria-label="Anterior" onClick={() => shift(-1)}>
          ‹
        </Button>
        <Button size="sm" variant="ghost" aria-label="Siguiente" onClick={() => shift(1)}>
          ›
        </Button>
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold capitalize">{title}</h3>
        <div className="inline-flex overflow-hidden rounded-md border">
          {(["dia", "semana", "mes"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn(
                "px-3 py-1 text-sm",
                mode === m ? "bg-accent font-semibold" : "hover:bg-accent"
              )}
            >
              {m === "dia" ? "Día" : m === "semana" ? "Semana" : "Mes"}
            </button>
          ))}
        </div>
      </div>

      {/* Equipo: ver la agenda de cada quien o de todos */}
      {(pros.length > 0 || placeList.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Agenda de:</span>
          <button
            type="button"
            onClick={() => setPro("todos")}
            className={cn(
              "rounded-md border px-3 py-1 text-sm",
              pro === "todos" ? "bg-accent font-semibold" : "hover:bg-accent"
            )}
          >
            Todos
          </button>
          {pros.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPro(p.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-sm",
                pro === p.id ? "bg-accent font-semibold" : "hover:bg-accent"
              )}
            >
              <span className="size-2.5 rounded-full" style={{ background: p.color }} />
              {p.name}
            </button>
          ))}
          {placeList.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setPro(`loc:${l.id}`)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-sm",
                pro === `loc:${l.id}` ? "bg-accent font-semibold" : "hover:bg-accent"
              )}
              title="Lugar que se reserva"
            >
              <span className="size-2.5 rounded-sm" style={{ background: l.color }} />
              {l.name}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
            />
            Ver canceladas
          </label>
        </div>
      )}

      {offscreenNext && (
        <button
          type="button"
          onClick={() => {
            const [y, m, d] = offscreenNext.dayKey.split("-").map(Number);
            setCursor(new Date(y as number, (m as number) - 1, d as number, 12));
          }}
          className="w-full rounded-md border px-3 py-2 text-left text-sm hover:brightness-95"
          style={{ background: TODAY_TINT, borderColor: "var(--accent)" }}
        >
          Próxima cita: <b>{nextLabel(offscreenNext.dayKey)} · {offscreenNext.time}</b>
          {offscreenNext.contact ? ` · ${offscreenNext.contact.name}` : ""} — ver en el calendario
        </button>
      )}

      {mode === "mes" && (
        <MonthGrid
          cursor={cursor}
          todayKey={todayKey}
          byDay={byDay}
          colorOf={colorOf}
          onDay={(d) => {
            setCursor(d);
            setMode("dia");
          }}
          onPick={pick}
          onMove={move}
        />
      )}
      {mode !== "mes" && (
        <TimeGrid
          days={
            mode === "dia"
              ? [cursor]
              : Array.from({ length: 7 }, (_, i) => addDays(mondayOf(cursor), i))
          }
          todayKey={todayKey}
          byDay={byDay}
          colorOf={colorOf}
          // En vista Día con "Todos" y equipo: una columna por profesional.
          splitPros={mode === "dia" && pro === "todos" ? pros : null}
          hoursFor={hoursFor}
          extraFor={extraFor}
          restOf={(id) => (id === null ? defaultRestMinutes : professionals.find((p) => p.id === id)?.restMinutes ?? 0)}
          nameOfExtra={(r) =>
            r.professionalId
              ? pros.find((x) => x.id === r.professionalId)?.name ?? "Persona"
              : r.locationId
                ? placeList.find((x) => x.id === r.locationId)?.name ?? "Lugar"
                : "Todo el negocio"
          }
          onRemoveExtra={
            onRemoveExtra
              ? async (id) => {
                  if (!await confirmDialog("¿Quitar este horario extra? Las citas ya agendadas en él no se cancelan.")) return;
                  setNotice(null);
                  const err = await onRemoveExtra(id);
                  if (err) setNotice(err);
                }
              : undefined
          }
          onPick={pick}
          onMove={move}
          onSlot={(day, time, proId) =>
            setCreating({ day, time, proId: proId ?? (pro !== "todos" && pro !== NO_PRO && !pro.startsWith("loc:") ? pro : null), placeId: pro.startsWith("loc:") ? pro.slice(4) : null })
          }
          onDay={(d) => {
            setCursor(d);
            setMode("dia");
          }}
        />
      )}

      {notice && (
        <p className="rounded-md border border-danger-soft bg-card px-3 py-2 text-sm text-danger-text">
          {notice}
        </p>
      )}
      <p className="text-xs text-text-3">
        Arrastra una cita para reprogramarla · haz clic en un espacio vacío para agendar, bloquear o abrir horario extra (verde).
      </p>

      {creating && (
        <CreateDialog
          slot={creating}
          pros={pros}
          places={places}
          onClose={() => setCreating(null)}
          onSubmit={async (p) => {
            const err = await onCreate(p);
            if (!err) setCreating(null);
            return err;
          }}
        />
      )}

      {selected && (
        <Detail
          b={selected}
          color={colorOf(selected)}
          busy={busy === selected.id}
          onClose={() => setSelected(null)}
          onAct={(body) => {
            onAct(selected.id, body);
            setSelected(null);
          }}
          onOpenList={onOpenList}
          onResolve={
            flags.closeFlow && onResolve && selected.kind === "session"
              ? () => {
                  onResolve(selected.id);
                  setSelected(null);
                }
              : undefined
          }
        />
      )}
    </div>
    </CalendarFlagsContext.Provider>
  );
}

/** Solo se mueven citas y bloqueos que siguen activos. */
const draggable = (b: CalBooking) => b.status === "agendada";

function Chip({ b, color, onPick, compact, live, pending }: { b: CalBooking; color: string; onPick: (b: CalBooking) => void; compact?: boolean; live?: boolean; pending?: boolean }) {
  const dead = b.status === "cancelada";
  return (
    <button
      type="button"
      draggable={draggable(b)}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", `${b.id}|${b.time}`)}
      onClick={() => onPick(b)}
      title={`${b.time} · ${b.kind === "block" ? "Bloqueo" : b.contact?.name ?? "Cita"}${b.kind !== "block" && b.professional ? ` · con ${b.professional.name}` : b.location ? ` · en ${b.location.name}` : ""}`}
      className={cn(
        "block w-full truncate rounded-sm border-l-[3px] px-1.5 py-0.5 text-left text-xs leading-tight hover:brightness-95",
        b.kind === "block" ? "bg-subtle text-text-2" : "bg-card",
        dead && "line-through opacity-50",
        b.status === "realizada" && "opacity-70",
        live && "booking-live",
        pending && "booking-pending"
      )}
      style={{
        borderLeftColor: b.kind === "block" ? "#94a3b8" : color,
        background: b.kind === "block" ? undefined : `${color}1f`,
        ...(live ? ({ "--live-ring": color } as CSSProperties) : {}),
      }}
    >
      {live && <LiveDot />}
      <span className="font-semibold">{b.time}</span>{" "}
      {b.kind === "block" ? "Bloqueo" : b.contact?.name || "Cita"}
      {!compact && b.serviceName ? ` · ${b.serviceName}` : ""}
      {b.kind !== "block" && b.professional ? ` · con ${b.professional.name}` : b.location ? ` · en ${b.location.name}` : ""}
    </button>
  );
}

/** Punto rojo + texto para lectores de pantalla: la cita en curso no depende solo del parpadeo. */
function LiveDot() {
  return (
    <>
      <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full bg-red-500 align-middle" />
      <span className="sr-only">En curso: </span>
    </>
  );
}

function MonthGrid({
  cursor, todayKey, byDay, colorOf, onDay, onPick, onMove,
}: {
  cursor: Date;
  todayKey: string;
  byDay: Map<string, CalBooking[]>;
  colorOf: (b: CalBooking) => string;
  onDay: (d: Date) => void;
  onPick: (b: CalBooking) => void;
  onMove: (id: string, day: string, time: string) => void;
}) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1, 12);
  const start = mondayOf(first);
  const weeks = Math.ceil(((first.getDay() + 6) % 7 + new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const nowMs = useNowMs();
  const flags = useContext(CalendarFlagsContext);
  return (
    <div className="overflow-hidden rounded-md border">
      <div className="grid grid-cols-7 border-b bg-subtle text-center text-xs font-semibold uppercase text-text-3">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1.5">{w}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const k = keyOf(d);
          // Las que están en curso van primero: no se esconden tras el «+N más».
          const items = liveFirst(byDay.get(k) ?? [], nowMs);
          const other = d.getMonth() !== cursor.getMonth();
          return (
            <div
              key={k}
              className={cn(
                "min-h-24 space-y-0.5 border-b border-r p-1 transition-colors hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]",
                other && "bg-subtle/60 text-text-3"
              )}
              style={{ borderColor: GRID_LINE }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const raw = e.dataTransfer.getData("text/plain");
                const [id, time] = raw.split("|");
                if (id && time) onMove(id, k, time);
              }}
            >
              <button
                type="button"
                onClick={() => onDay(d)}
                className={cn(
                  "mb-0.5 inline-flex size-6 items-center justify-center rounded-full text-xs hover:bg-accent",
                  k === todayKey && "bg-primary font-bold text-primary-foreground hover:bg-primary"
                )}
              >
                {d.getDate()}
              </button>
              {items.slice(0, 3).map((b) => (
                <Chip key={b.id} b={b} color={colorOf(b)} onPick={onPick} compact live={isInProgress(b, nowMs)} pending={flags.pendingHighlight && isPendingResolution(b, nowMs)} />
              ))}
              {items.length > 3 && (
                <button type="button" onClick={() => onDay(d)} className="text-xs text-brand-text hover:underline">
                  +{items.length - 3} más
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TimeGrid({
  days, todayKey, byDay, colorOf, splitPros, hoursFor, extraFor, nameOfExtra, onRemoveExtra, onPick, onDay, onMove, onSlot, restOf,
}: {
  days: Date[];
  todayKey: string;
  byDay: Map<string, CalBooking[]>;
  colorOf: (b: CalBooking) => string;
  splitPros: { id: string; name: string; color: string }[] | null;
  hoursFor: (proId: string | null, day: Date) => (CalInterval & { color: string })[];
  extraFor: (proId: string | null, day: Date) => CalExtraHour[];
  nameOfExtra: (r: CalExtraHour) => string;
  onRemoveExtra?: (id: string) => void;
  onPick: (b: CalBooking) => void;
  onDay: (d: Date) => void;
  onMove: (id: string, day: string, time: string) => void;
  onSlot: (day: string, time: string, proId: string | null) => void;
  /** Descanso entre citas (min) de una persona: se pinta como franja bajo cada cita. */
  restOf: (proId: string | null) => number;
}) {
  // Minutos (a saltos de 15) que corresponden a la posición vertical de un evento del ratón.
  const snapMinutes = (e: { clientY: number; currentTarget: HTMLElement }, from: number) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const min = Math.max(0, Math.round(((y / HOUR_PX) * 60) / 15) * 15) + from * 60;
    return Math.min(min, 23 * 60 + 45);
  };
  const snap = (e: { clientY: number; currentTarget: HTMLElement }, from: number) => hm(snapMinutes(e, from));
  // Dónde está el ratón sobre un hueco vacío: marca la franja y la columna para ver qué se va a elegir.
  const [hover, setHover] = useState<{ key: string; min: number } | null>(null);
  // Rango horario: 8–20 por defecto, ampliado si hay citas fuera de él.
  const [from, to] = useMemo(() => {
    let lo = 8, hi = 20;
    for (const d of days)
      for (const b of byDay.get(keyOf(d)) ?? []) {
        // Los bloqueos (p. ej. un día completo) se recortan al horario visible, no lo amplían.
        if (b.kind === "block") continue;
        lo = Math.min(lo, Math.floor(b.startMinutes / 60));
        hi = Math.max(hi, Math.ceil((b.startMinutes + b.durationMinutes) / 60));
      }
    // El horario extra también amplía lo visible (una guardia nocturna o de madrugada).
    for (const d of days)
      for (const r of extraFor(null, d)) {
        const a = toMin(r.start);
        const z = toMin(r.end);
        if (Number.isNaN(a) || Number.isNaN(z)) continue;
        lo = Math.min(lo, Math.floor(a / 60));
        hi = Math.max(hi, Math.ceil(z / 60));
      }
    return [lo, Math.min(hi, 24)];
  }, [days, byDay, extraFor]);
  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  // La hora se actualiza sola cada 30 s: mueve la línea roja y marca las citas en curso.
  const nowMs = useNowMs();
  const flags = useContext(CalendarFlagsContext);
  const now = new Date(nowMs || Date.now());
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // Columnas: cada día, o cada profesional dentro del día.
  type Col = { key: string; label: string; day: Date; proId: string | null; color?: string };
  const cols: Col[] = splitPros && splitPros.length > 0
    ? [
        ...splitPros.map((p) => ({ key: p.id, label: p.name, day: days[0] as Date, proId: p.id, color: p.color })),
        { key: NO_PRO, label: "Sin asignar", day: days[0] as Date, proId: NO_PRO },
      ]
    : days.map((d) => ({ key: keyOf(d), label: "", day: d, proId: null }));

  return (
    <div className="overflow-x-auto rounded-md border">
      <div style={{ minWidth: Math.max(560, cols.length * 110) }}>
        <div className="flex border-b bg-subtle text-xs" style={{ borderBottomColor: GRID_LINE }}>
          <div className="w-12 shrink-0" />
          {cols.map((c) => {
            const k = keyOf(c.day);
            return (
              <div
                key={c.key}
                className="flex-1 border-l py-1.5 text-center transition-colors"
                style={{
                  borderLeftColor: GRID_LINE,
                  ...(k === todayKey ? { background: TODAY_TINT_STRONG } : {}),
                  ...(hover?.key === c.key ? { background: HOVER_HEAD, boxShadow: `inset 0 -2px 0 ${HOVER_EDGE}` } : {}),
                }}
              >
                {c.label ? (
                  <span className="inline-flex items-center gap-1 font-semibold">
                    {c.color && <span className="size-2 rounded-full" style={{ background: c.color }} />}
                    {c.label}
                  </span>
                ) : (
                  <button type="button" onClick={() => onDay(c.day)} className="hover:underline">
                    <span className="uppercase text-text-3">{WEEKDAYS[(c.day.getDay() + 6) % 7]}</span>{" "}
                    <span className={cn("inline-flex size-6 items-center justify-center rounded-full font-semibold", k === todayKey && "bg-primary text-primary-foreground")}>
                      {c.day.getDate()}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex">
          <div className="w-12 shrink-0">
            {hours.map((h) => (
              <div key={h} style={{ height: HOUR_PX }} className="-mt-px pr-1 text-right text-xs text-text-3">
                {pad(h)}:00
              </div>
            ))}
          </div>
          {cols.map((c) => {
            const k = keyOf(c.day);
            const items = (byDay.get(k) ?? []).filter((b) =>
              c.proId === null ? true : c.proId === NO_PRO ? !b.professional && !b.location : b.professional?.id === c.proId
            );
            // Descanso que va justo después de cada cita de la columna (recortado donde empieza la siguiente).
            const rests = restAfter(items, restOf);
            return (
              <div
                key={c.key}
                className="relative flex-1 cursor-cell border-l"
                style={{ height: hours.length * HOUR_PX, borderLeftColor: GRID_LINE, ...(k === todayKey ? { background: TODAY_TINT } : {}) }}
                onClick={(e) => {
                  if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.bg) {
                    onSlot(k, snap({ clientY: e.clientY, currentTarget: e.currentTarget }, from), c.proId === NO_PRO ? null : c.proId);
                  }
                }}
                onMouseMove={(e) => {
                  const t = e.target as HTMLElement;
                  // Sobre una cita o un bloqueo no se marca nada: ahí el clic abre esa cita.
                  if (e.target !== e.currentTarget && !t.dataset.bg) {
                    setHover((h) => (h ? null : h));
                    return;
                  }
                  const min = snapMinutes({ clientY: e.clientY, currentTarget: e.currentTarget }, from);
                  setHover((h) => (h && h.key === c.key && h.min === min ? h : { key: c.key, min }));
                }}
                onMouseLeave={() => setHover(null)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const [id] = e.dataTransfer.getData("text/plain").split("|");
                  if (id) onMove(id, k, snap(e, from));
                }}
              >
                {hoursFor(c.proId, c.day).map((iv, i) => {
                  const a = Math.max(toMin(iv.start), from * 60);
                  const z = Math.min(toMin(iv.end), to * 60);
                  if (Number.isNaN(a) || Number.isNaN(z) || z <= a) return null;
                  return (
                    <div
                      key={`active-${i}`}
                      className="pointer-events-none absolute inset-x-0"
                      style={{ top: ((a - from * 60) / 60) * HOUR_PX, height: ((z - a) / 60) * HOUR_PX, background: activeTint(iv.color) }}
                    />
                  );
                })}
                {extraFor(c.proId, c.day).map((r) => {
                  const a = Math.max(toMin(r.start), from * 60);
                  const z = Math.min(toMin(r.end), to * 60);
                  if (Number.isNaN(a) || Number.isNaN(z) || z <= a) return null;
                  return (
                    <div
                      key={`extra-${r.id}-${c.key}`}
                      className="pointer-events-none absolute inset-x-0 z-[1] border-y border-dashed border-green-600/60"
                      style={{
                        top: ((a - from * 60) / 60) * HOUR_PX,
                        height: ((z - a) / 60) * HOUR_PX,
                        background: "color-mix(in srgb, #16a34a 14%, transparent)",
                      }}
                    >
                      <button
                        type="button"
                        title={`Horario extra · ${nameOfExtra(r)} · ${r.start}–${r.end}${r.notes ? ` · ${r.notes}` : ""}${onRemoveExtra ? " — clic para quitarlo" : ""}`}
                        disabled={!onRemoveExtra}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveExtra?.(r.id);
                        }}
                        className="pointer-events-auto m-0.5 max-w-full truncate rounded-sm bg-green-600/90 px-1 py-px text-left text-xs font-semibold leading-tight text-white hover:bg-green-700 disabled:cursor-default"
                      >
                        Extra · {r.start}–{r.end}
                        {c.proId === null || c.proId === NO_PRO ? ` · ${nameOfExtra(r)}` : ""}
                      </button>
                    </div>
                  );
                })}
                {hours.map((h) => (
                  <div key={h} data-bg="1" style={{ height: HOUR_PX, borderTopColor: GRID_LINE }} className="border-t">
                    <div data-bg="1" style={{ height: "50%", borderBottom: `1px dashed ${GRID_LINE_SOFT}` }} />
                  </div>
                ))}
                {k === todayKey && nowMin >= from * 60 && nowMin <= to * 60 && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 h-px bg-red-500" style={{ top: ((nowMin - from * 60) / 60) * HOUR_PX }}>
                    <span className="absolute -left-1 -top-1 size-2 rounded-full bg-red-500" />
                  </div>
                )}
                {hover?.key === c.key && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 z-[5] rounded-sm"
                    style={{
                      top: ((hover.min - from * 60) / 60) * HOUR_PX,
                      height: (HOVER_MINUTES / 60) * HOUR_PX,
                      background: HOVER_FILL,
                      border: `1px solid ${HOVER_EDGE}`,
                    }}
                  >
                    <span className="absolute left-1 top-0.5 rounded-sm bg-card/90 px-1 text-xs font-semibold leading-4 text-brand-text">
                      {hm(hover.min)}
                    </span>
                  </div>
                )}
                {layout(items).map(({ b, lane, lanes }) => {
                  const color = c.color ?? colorOf(b);
                  const dead = b.status === "cancelada";
                  const live = isInProgress(b, nowMs);
                  const pending = flags.pendingHighlight && isPendingResolution(b, nowMs);
                  const restMin = rests.get(b.id) ?? 0;
                  const restTop = ((Math.max(b.startMinutes + b.durationMinutes, from * 60) - from * 60) / 60) * HOUR_PX;
                  const restEnd = Math.min(b.startMinutes + b.durationMinutes + restMin, to * 60);
                  const restHeight = ((restEnd - Math.max(b.startMinutes + b.durationMinutes, from * 60)) / 60) * HOUR_PX;
                  return (
                    <Fragment key={b.id}>
                    {restMin > 0 && restHeight > 0 && (
                      <div
                        aria-label={`Descanso de ${restMin} min`}
                        title={`Descanso de ${restMin} min: este espacio no se puede agendar`}
                        className="absolute z-[1] flex cursor-not-allowed items-center overflow-hidden rounded-sm px-1 text-[10px] font-medium leading-none text-text-3"
                        style={{
                          top: restTop,
                          height: Math.max(8, restHeight - 1),
                          left: `calc(${(lane / lanes) * 100}% + 1px)`,
                          width: `calc(${100 / lanes}% - 2px)`,
                          background: REST_STRIPES,
                        }}
                        onClick={(e) => e.stopPropagation()}
                        // El descanso no se puede cubrir: ni con clic para crear ni soltando una cita arrastrada encima.
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                      >
                        {restHeight >= 12 && <span className="truncate">Descanso · {restMin} min</span>}
                      </div>
                    )}
                    <button
                      type="button"
                      draggable={draggable(b)}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", `${b.id}|${b.time}`)}
                      onClick={() => onPick(b)}
                      title={`${b.time} · ${b.contact?.name ?? "Cita"}${b.professional ? ` · con ${b.professional.name}` : b.location ? ` · en ${b.location.name}` : ""}`}
                      className={cn(
                        "absolute flex flex-col justify-start overflow-hidden rounded-sm border-l-[3px] px-1 py-0.5 text-left text-xs leading-tight hover:brightness-95",
                        dead && "line-through opacity-50",
                        b.status === "realizada" && "opacity-70",
                        live && "booking-live",
                        pending && "booking-pending"
                      )}
                      style={{
                        ...(live ? ({ "--live-ring": c.color ?? colorOf(b) } as CSSProperties) : {}),
                        top: ((Math.max(b.startMinutes, from * 60) - from * 60) / 60) * HOUR_PX,
                        height: Math.max(
                          20,
                          ((Math.min(b.startMinutes + b.durationMinutes, to * 60) - Math.max(b.startMinutes, from * 60)) / 60) * HOUR_PX - 2
                        ),
                        left: `calc(${(lane / lanes) * 100}% + 1px)`,
                        width: `calc(${100 / lanes}% - 2px)`,
                        borderLeftColor: b.kind === "block" ? "#94a3b8" : color,
                        background: b.kind === "block" ? "var(--subtle, #f1f5f9)" : `${color}26`,
                      }}
                    >
                      <span className="block w-full text-left">
                        {live && <LiveDot />}
                        <span className="font-semibold">{b.time}</span>{" "}
                        {b.kind === "block" ? (b.startMinutes === 0 && b.durationMinutes >= 1380 ? "Bloqueo · todo el día" : "Bloqueo") : b.contact?.name || "Cita"}
                        {b.serviceName && (
                          <div className="truncate text-text-3">
                            {b.serviceName}
                            {b.kind !== "block" && (b.partySize ?? 1) > 1 ? ` · ${b.partySize} personas` : ""}
                          </div>
                        )}
                        {b.kind !== "block" && b.professional && (
                          <div className="truncate font-medium" style={{ color }}>
                            con {b.professional.name}
                          </div>
                        )}
                      </span>
                    </button>
                    </Fragment>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Reparte en carriles las citas que se traslapan para que no se tapen. */
function layout(items: CalBooking[]) {
  const out: { b: CalBooking; lane: number; lanes: number }[] = [];
  let group: { b: CalBooking; lane: number; end: number }[] = [];
  let groupEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...group.map((g) => g.lane + 1));
    for (const g of group) out.push({ b: g.b, lane: g.lane, lanes });
    group = [];
  };
  for (const b of [...items].sort((a, c) => a.startMinutes - c.startMinutes)) {
    if (b.startMinutes >= groupEnd) {
      flush();
      groupEnd = -1;
    }
    const taken = new Set(group.filter((g) => g.end > b.startMinutes).map((g) => g.lane));
    let lane = 0;
    while (taken.has(lane)) lane++;
    const end = b.startMinutes + b.durationMinutes;
    group.push({ b, lane, end });
    groupEnd = Math.max(groupEnd, end);
  }
  flush();
  return out;
}

function Detail({
  b, color, busy, onClose, onAct, onOpenList, onResolve,
}: {
  b: CalBooking;
  color: string;
  busy: boolean;
  onClose: () => void;
  onAct: (body: unknown) => void;
  onOpenList: () => void;
  /** Con el seguimiento encendido: «Realizada» abre la ventana de cobro y cliente. */
  onResolve?: () => void;
}) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [extras, setExtras] = useState<ChangeExtras>(EMPTY_CHANGE);
  const flags = useContext(CalendarFlagsContext);
  const nowMs = useNowMs();
  const pendingNote = flags.pendingHighlight && isPendingResolution(b, nowMs);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-sm space-y-3 rounded-lg border bg-card p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <span className="mt-1.5 size-3 shrink-0 rounded-full" style={{ background: b.kind === "block" ? "#94a3b8" : color }} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{b.kind === "block" ? "Bloqueo" : b.contact?.name || "Cita"}</p>
            <p className="text-sm text-text-3">
              {b.kind === "block" && b.startMinutes === 0 && b.durationMinutes >= 1380
                ? `${b.dayKey} · todo el día`
                : `${b.dayKey} · ${b.time}–${hm(b.startMinutes + b.durationMinutes)} (${b.durationMinutes} min)`}
            </p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-text-3 hover:text-foreground">✕</button>
        </div>
        <div className="space-y-1 text-sm">
          <p><span className="text-text-3">Estado:</span> {STATUS_LABEL[b.status]}{b.isTest ? " · Prueba" : ""}</p>
          {pendingNote && (
            <p className="rounded-md border border-warning-soft bg-warning-tint px-2 py-1 text-warning-text">
              Esta cita ya terminó: ¿se realizó? Márcala para cerrarla.
            </p>
          )}
          {b.serviceName && <p><span className="text-text-3">Servicio:</span> {b.serviceName}</p>}
          {b.kind !== "block" && (b.partySize ?? 1) > 1 && (
            <p>
              <span className="text-text-3">Personas:</span> {b.partySize}
              {b.companions ? ` · ${b.companions}` : ""}
            </p>
          )}
          {b.professional && <p><span className="text-text-3">Con:</span> {b.professional.name}</p>}
          {b.kind !== "block" && b.contact && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
              <a
                href={b.conversationId ? `/comunicacion/bandeja?conversation=${b.conversationId}` : `/comunicacion/bandeja?contact=${b.contact.id}`}
                className="font-medium text-brand-text hover:underline"
              >
                Abrir conversación con {b.contact.name || "el cliente"}
              </a>
              {b.conversationId && (
                <a href={`/comunicacion/bandeja?contact=${b.contact.id}`} className="text-brand-text hover:underline">
                  Ver contacto
                </a>
              )}
            </p>
          )}
          {b.location && <p><span className="text-text-3">Lugar:</span> {b.location.name}</p>}
          {b.notes && <p><span className="text-text-3">Notas:</span> {b.notes}</p>}
          {b.meetingLink && (
            <a href={b.meetingLink} target="_blank" rel="noreferrer noopener" className="text-brand-text hover:underline">
              Enlace de la reunión
            </a>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {b.status === "agendada" && b.kind === "session" && (
            <>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => (onResolve ? onResolve() : onAct({ action: "status", status: "realizada" }))}>
                Realizada
              </Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAct({ action: "status", status: "no_show" })}>
                No asistió
              </Button>
            </>
          )}
          {b.status === "agendada" && !confirmCancel && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmCancel(true)}>
              {b.kind === "block" ? "Quitar bloqueo" : "Cancelar"}
            </Button>
          )}
          {b.status === "agendada" && confirmCancel && (
            <div className="flex w-full flex-wrap items-center gap-2 rounded-md border border-danger-soft bg-danger-tint p-2">
              <span className="text-sm text-danger-text">
                {b.kind === "block" ? "¿Quitar este bloqueo?" : "¿Cancelar esta cita?"}
              </span>
              <ChangeNoticeFields
                idPrefix={`cal-${b.id}`}
                value={extras}
                onChange={setExtras}
                canNotify={b.kind === "session" && Boolean(b.contact)}
              />
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => onAct({ action: "cancel", ...changePayload(extras, b.kind === "session" && Boolean(b.contact)) })}
              >
                {b.kind === "block" ? "Sí, quitar" : "Sí, cancelar cita"}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmCancel(false)}>
                No, conservar
              </Button>
            </div>
          )}
          <Button size="sm" variant="ghost" onClick={() => { onClose(); onOpenList(); }}>
            Reprogramar / más en Lista
          </Button>
        </div>
      </div>
    </div>
  );
}

type Contact = { id: string; name: string; phone?: string | null };
type Service = {
  id: string;
  name: string;
  durationMinutes?: number;
  extraMinutesPerPerson?: number;
  pricePerPerson?: boolean;
};

function CreateDialog({
  slot, pros, places, onClose, onSubmit,
}: {
  slot: { day: string; time: string; proId: string | null; placeId?: string | null };
  pros: { id: string; name: string }[];
  places: CalPlace[];
  onClose: () => void;
  onSubmit: (p: CreatePayload) => Promise<string | null>;
}) {
  const [kind, setKind] = useState<"session" | "block" | "open">("session");
  /** Una cita con una persona, o la reserva de un lugar (salón, sala…). */
  const [target, setTarget] = useState<"person" | "place">(slot.placeId ? "place" : "person");
  const [placeId, setPlaceId] = useState<string>(slot.placeId ?? places[0]?.id ?? "");
  const [placeMinutes, setPlaceMinutes] = useState<number>(60);
  // A quién aplica un bloqueo o un horario extra: "" = todo el negocio, "pro:<id>" o "loc:<id>".
  const initialWho = slot.placeId ? `loc:${slot.placeId}` : slot.proId ? `pro:${slot.proId}` : "";
  const [blockWho, setBlockWho] = useState<string>(initialWho);
  const [openWho, setOpenWho] = useState<string>(initialWho);
  const [openEnd, setOpenEnd] = useState<string>(() => {
    const s = toMin(slot.time);
    return Number.isNaN(s) ? "18:00" : hm(Math.min(s + 120, 23 * 60 + 45));
  });
  const [openEndDay, setOpenEndDay] = useState(slot.day);
  const [time, setTime] = useState(slot.time);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Contact[]>([]);
  const [contact, setContact] = useState<Contact | null>(null);
  // Agendar a alguien que aún no existe en el CRM (sin redes): solo nombre, teléfono opcional.
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [proId, setProId] = useState<string>(slot.proId ?? "");
  const [services, setServices] = useState<Service[]>([]);
  const [servicesLoaded, setServicesLoaded] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [minutes, setMinutes] = useState(60);
  // Duración de la cita con una persona: sale del servicio y se puede ajustar con la hora de fin.
  const [defaultMinutes, setDefaultMinutes] = useState(60);
  const [sessionMinutes, setSessionMinutes] = useState<number | null>(null);
  // Bloqueo: por horas (inicio y fin), un día completo o un rango de días (hasta meses).
  const [blockType, setBlockType] = useState<"hours" | "day" | "range">("hours");
  const [endDay, setEndDay] = useState(slot.day);
  const [notes, setNotes] = useState("");
  // Cuántas personas van en la cita (quien agenda cuenta como 1) y quiénes son.
  const [people, setPeople] = useState(1);
  const [companions, setCompanions] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void fetch("/api/calendar/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { settings?: { slotMinutes?: number } } | null) => {
        const m = d?.settings?.slotMinutes;
        if (m && m >= 5) setDefaultMinutes(m);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void fetch("/api/calendar/services")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { services?: Service[] } | null) => setServices(d?.services ?? []))
      .catch(() => undefined)
      .finally(() => setServicesLoaded(true));
  }, []);

  useEffect(() => {
    if (kind !== "session" || contact || q.trim().length < 2) {
      setFound([]);
      return;
    }
    const t = setTimeout(() => {
      void fetch(`/api/contacts?q=${encodeURIComponent(q.trim())}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { contacts?: Contact[] } | null) => setFound((d?.contacts ?? []).slice(0, 6)))
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [q, kind, contact]);

  const service = services.find((sv) => sv.id === serviceId) ?? null;
  // Duración vigente de la cita: la que se ajustó a mano, la del servicio o la estándar del negocio.
  // Un grupo puede alargar la cita según el servicio (0 min extra = no la alarga).
  const serviceDur = service?.durationMinutes ? partyMinutes(service.durationMinutes, service.extraMinutesPerPerson ?? 0, people) : null;
  const sessionDur = sessionMinutes ?? serviceDur ?? defaultMinutes;
  const startMin = toMin(time);
  const endTime = Number.isNaN(startMin) ? "" : hm(startMin + sessionDur);
  const endsNextDay = !Number.isNaN(startMin) && startMin + sessionDur >= 24 * 60;
  const blockEnd = Number.isNaN(startMin) ? "" : hm(startMin + minutes);
  const place = places.find((p) => p.id === placeId) ?? null;
  // Al cambiar de lugar, la duración se ajusta a las que ese lugar admite.
  useEffect(() => {
    if (place && !place.rentalMinutes.includes(placeMinutes)) setPlaceMinutes(place.rentalMinutes[0] ?? 60);
  }, [place, placeMinutes]);

  async function save() {
    setErr(null);
    const newContact = creating && newName.trim() ? { name: newName.trim(), phone: newPhone.trim() || undefined } : undefined;
    if (kind === "session" && !contact && !newContact) return setErr("Elige a la persona a la que se agenda, o captura su nombre");
    if (kind === "session" && target === "place" && !place) return setErr("Elige el lugar que se reserva");
    if (kind === "block" && blockType === "hours" && !(minutes >= 5)) return setErr("La hora de fin debe ser después de la de inicio");
    if (kind === "session" && target === "person" && (Number.isNaN(startMin) || startMin + sessionDur > 24 * 60)) {
      return setErr("La cita debe terminar el mismo día: revisa la hora de fin");
    }
    if (kind === "block" && blockType === "range" && endDay < slot.day) return setErr("El último día debe ser igual o posterior al primero");
    if (kind === "open") {
      const a = toMin(time);
      const z = toMin(openEnd);
      if (Number.isNaN(a) || Number.isNaN(z) || z - a < 15) return setErr("La hora de fin debe ser al menos 15 minutos después de la de inicio");
      if (openEndDay < slot.day) return setErr("El último día debe ser igual o posterior al primero");
    }
    setSaving(true);
    const whoOf = (v: string) => ({
      professionalId: v.startsWith("pro:") ? v.slice(4) : null,
      locationId: v.startsWith("loc:") ? v.slice(4) : null,
    });
    const e =
      kind === "open"
        ? await onSubmit({
            kind: "open",
            day: slot.day,
            endDay: openEndDay,
            startTime: time,
            endTime: openEnd,
            ...whoOf(openWho),
            notes,
          })
        : kind === "block"
        ? await onSubmit(
            blockType === "hours"
              ? { kind: "block", day: slot.day, time, durationMinutes: minutes, notes, ...whoOf(blockWho) }
              : {
                  kind: "block",
                  day: slot.day,
                  time: "00:00",
                  allDay: true,
                  endDay: blockType === "range" ? endDay : slot.day,
                  notes,
                  ...whoOf(blockWho),
                }
          )
        : target === "place"
          ? await onSubmit({
              kind: "session",
              day: slot.day,
              time,
              contactId: contact?.id,
              newContact: contact ? undefined : newContact,
              professionalId: null,
              serviceId: null,
              locationId: place!.id,
              durationMinutes: placeMinutes,
              notes,
            })
          : await onSubmit({
            kind: "session",
            day: slot.day,
            time,
            contactId: contact?.id,
            newContact: contact ? undefined : newContact,
            professionalId: proId || null,
            serviceId: serviceId || null,
            durationMinutes: sessionDur,
            partySize: people,
            companions: companions.trim() || undefined,
            notes,
          });
    setSaving(false);
    if (e) setErr(e);
  }

  const field = "w-full rounded-md border bg-card px-2 py-1.5 text-sm";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-sm space-y-3 rounded-lg border bg-card p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center">
          <p className="flex-1 font-semibold">Nuevo · {slot.day}</p>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="text-text-3 hover:text-foreground">✕</button>
        </div>
        <div className="inline-flex overflow-hidden rounded-md border">
          {(["session", "block", "open"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn("px-3 py-1 text-sm", kind === k ? "bg-accent font-semibold" : "hover:bg-accent")}
            >
              {k === "session" ? "Cita" : k === "block" ? "Bloqueo" : "Horario extra"}
            </button>
          ))}
        </div>
        {kind === "session" && places.length > 0 && (
          <div className="inline-flex overflow-hidden rounded-md border">
            {(["person", "place"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTarget(t)}
                className={cn("px-3 py-1 text-sm", target === t ? "bg-accent font-semibold" : "hover:bg-accent")}
              >
                {t === "person" ? "Con una persona" : "Reservar un lugar"}
              </button>
            ))}
          </div>
        )}
        {kind === "block" && (
          <div className="inline-flex flex-wrap overflow-hidden rounded-md border">
            {(
              [
                ["hours", "Por horas"],
                ["day", "Día completo"],
                ["range", "Varios días"],
              ] as const
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                onClick={() => setBlockType(t)}
                className={cn("px-3 py-1 text-sm", blockType === t ? "bg-accent font-semibold" : "hover:bg-accent")}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {kind === "open" && (
          <div className="space-y-3 text-sm">
            <p className="text-xs text-text-3">
              Abre horas en que se puede agendar además del horario de siempre: una guardia, un sábado de campaña, un lugar
              que ese día sí abre. Las citas existentes no cambian.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-text-3">Desde</span>
                <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className={field} />
              </label>
              <label className="block space-y-1">
                <span className="text-text-3">Hasta</span>
                <input type="time" step={900} value={openEnd} onChange={(e) => setOpenEnd(e.target.value)} className={field} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <span className="text-text-3">Desde el día</span>
                <p className="rounded-md border bg-subtle px-2 py-1.5">{slot.day}</p>
              </div>
              <label className="block space-y-1">
                <span className="text-text-3">Hasta el día (incluido)</span>
                <input type="date" min={slot.day} value={openEndDay} onChange={(e) => setOpenEndDay(e.target.value)} className={field} />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-text-3">Quién atiende en ese horario</span>
              <select value={openWho} onChange={(e) => setOpenWho(e.target.value)} className={field}>
                <option value="">Todo el negocio</option>
                {pros.map((p) => (
                  <option key={p.id} value={`pro:${p.id}`}>{p.name}</option>
                ))}
                {places.map((l) => (
                  <option key={l.id} value={`loc:${l.id}`}>Lugar: {l.name}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {(kind === "session" && target === "person") || (kind === "block" && blockType === "hours") ? (
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-sm">
              <span className="text-text-3">Hora de inicio</span>
              <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className={field} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-text-3">Hora de fin</span>
              <input
                type="time"
                step={900}
                value={kind === "block" ? blockEnd : endTime}
                onChange={(e) => {
                  const end = toMin(e.target.value);
                  if (Number.isNaN(end) || Number.isNaN(startMin)) return;
                  const diff = end - startMin;
                  if (kind === "block") setMinutes(diff);
                  else setSessionMinutes(diff >= 5 ? diff : null);
                }}
                className={field}
              />
            </label>
          </div>
        ) : kind === "session" ? (
          <label className="block space-y-1 text-sm">
            <span className="text-text-3">Hora de inicio</span>
            <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className={field} />
          </label>
        ) : null}
        {kind === "session" && target === "person" && (
          <p className="-mt-1 text-xs text-text-3">
            Dura {durLabel(sessionDur)}
            {service ? ` · ${service.name}` : ""}
            {endsNextDay ? " · pasa de la medianoche: ajusta la hora de fin" : ""}
          </p>
        )}
        {kind === "block" && blockType === "hours" && (
          <p className="-mt-1 text-xs text-text-3">{minutes >= 5 ? `Se bloquea ${durLabel(minutes)}` : "La hora de fin debe ser después de la de inicio"}</p>
        )}
        {kind === "block" && blockType === "range" && (
          <div className="space-y-2 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <span className="text-text-3">Desde</span>
                <p className="rounded-md border bg-subtle px-2 py-1.5">{slot.day}</p>
              </div>
              <label className="block space-y-1">
                <span className="text-text-3">Hasta (incluido)</span>
                <input type="date" min={slot.day} value={endDay} onChange={(e) => setEndDay(e.target.value)} className={field} />
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["Una semana", isoPlus(slot.day, 6)],
                  ["Hasta fin de mes", endOfMonth(slot.day)],
                  ["Todo el mes siguiente", endOfMonth(isoPlus(endOfMonth(slot.day), 1))],
                ] as const
              ).map(([label, to]) => (
                <button key={label} type="button" onClick={() => setEndDay(to)} className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-accent">
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        {kind === "block" && blockType !== "hours" && (
          <p className="-mt-1 text-xs text-text-3">
            {blockType === "day"
              ? `Se bloquea todo el ${slot.day}.`
              : `Se bloquean todos los días del ${slot.day} al ${endDay}, completos.`}
          </p>
        )}

        {kind === "open" ? null : kind === "session" ? (
          <>
            <div className="space-y-1 text-sm">
              <span className="text-text-3">Contacto</span>
              {contact ? (
                <div className="flex items-center gap-2">
                  <span className="flex-1 font-medium">{contact.name}</span>
                  <button type="button" className="text-xs text-brand-text hover:underline" onClick={() => { setContact(null); setQ(""); }}>
                    Cambiar
                  </button>
                </div>
              ) : (
                <>
                  {!creating && (
                    <>
                      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o teléfono" className={field} />
                      {found.map((c) => (
                        <button key={c.id} type="button" onClick={() => setContact(c)} className="block w-full rounded-sm px-2 py-1 text-left hover:bg-accent">
                          {c.name} {c.phone && <span className="text-text-3">· {c.phone}</span>}
                        </button>
                      ))}
                    </>
                  )}
                  {creating ? (
                    <div className="space-y-2 rounded-md border bg-subtle p-2">
                      <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nombre de la persona" maxLength={120} className={field} autoFocus />
                      <input
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        inputMode="tel"
                        placeholder="Teléfono con código de país (opcional)"
                        className={field}
                      />
                      <p className="text-xs text-text-3">Sin teléfono tampoco hay problema: queda guardado como contacto solo para la agenda.</p>
                      <button type="button" className="text-xs text-brand-text hover:underline" onClick={() => setCreating(false)}>
                        Mejor buscar un contacto existente
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="text-xs font-semibold text-brand-text hover:underline"
                      onClick={() => {
                        setCreating(true);
                        setNewName(q.trim());
                      }}
                    >
                      + Agendar a alguien que no está en el CRM
                    </button>
                  )}
                </>
              )}
            </div>
            {target === "place" && (
              <>
                <label className="block space-y-1 text-sm">
                  <span className="text-text-3">Lugar</span>
                  <select value={placeId} onChange={(e) => setPlaceId(e.target.value)} className={field}>
                    {places.map((l) => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </label>
                {place && (
                  <label className="block space-y-1 text-sm">
                    <span className="text-text-3">Duración</span>
                    <select value={placeMinutes} onChange={(e) => setPlaceMinutes(Number(e.target.value))} className={field}>
                      {place.rentalMinutes.map((m) => (
                        <option key={m} value={m}>
                          {m % 60 === 0 ? `${m / 60} h` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`}
                          {place.hourlyPriceCents != null ? ` — $${((place.hourlyPriceCents * m) / 60 / 100).toLocaleString("es-MX")} ${place.priceCurrency}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {target === "person" && pros.length > 0 && (
              <label className="block space-y-1 text-sm">
                <span className="text-text-3">Con</span>
                <select value={proId} onChange={(e) => setProId(e.target.value)} className={field}>
                  <option value="">Asignación automática</option>
                  {pros.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
            )}
            {target === "person" && (
              <label className="block space-y-1 text-sm">
                <span className="text-text-3">Servicio</span>
                <select
                  value={serviceId}
                  onChange={(e) => {
                    setServiceId(e.target.value);
                    // Elegir un servicio vuelve a su duración (la hora de fin se recalcula).
                    setSessionMinutes(null);
                  }}
                  className={field}
                >
                  <option value="">Sin servicio · {durLabel(defaultMinutes)}</option>
                  {services.map((sv) => (
                    <option key={sv.id} value={sv.id}>
                      {sv.name}
                      {sv.durationMinutes ? ` · ${durLabel(sv.durationMinutes)}` : ""}
                    </option>
                  ))}
                </select>
                {servicesLoaded && services.length === 0 && (
                  <span className="block text-xs text-text-3">
                    Aún no hay servicios con duración.{" "}
                    <a href="/negocio/agenda" className="text-brand-text hover:underline">
                      Créalos en Negocio → Agenda
                    </a>
                    .
                  </span>
                )}
              </label>
            )}
          </>
        ) : (
          <>
          {(places.length > 0 || pros.length > 0) && (
            <label className="block space-y-1 text-sm">
              <span className="text-text-3">Qué se bloquea</span>
              <select value={blockWho} onChange={(e) => setBlockWho(e.target.value)} className={field}>
                <option value="">Todo el negocio</option>
                {pros.map((p) => (
                  <option key={p.id} value={`pro:${p.id}`}>Solo {p.name}</option>
                ))}
                {places.map((l) => (
                  <option key={l.id} value={`loc:${l.id}`}>Solo {l.name}</option>
                ))}
              </select>
            </label>
          )}
          </>
        )}

        {kind === "session" && target === "person" && (
          <div className="space-y-1.5 text-sm">
            <label className="flex items-center gap-2">
              <span className="text-text-3">Personas</span>
              <input
                type="number"
                min={1}
                max={50}
                value={people}
                onChange={(e) => setPeople(Math.min(50, Math.max(1, Math.round(Number(e.target.value)) || 1)))}
                aria-label="Personas que van en la cita"
                className={cn(field, "w-20")}
              />
            </label>
            {people > 1 && (
              <input
                value={companions}
                onChange={(e) => setCompanions(e.target.value)}
                placeholder="Nombres de quienes van con él o ella (opcional)"
                aria-label="Acompañantes"
                className={field}
              />
            )}
            {people > 1 && service && ((service.extraMinutesPerPerson ?? 0) > 0 || service.pricePerPerson) && (
              <p className="text-xs text-text-3">
                {(service.extraMinutesPerPerson ?? 0) > 0 ? `Dura ${durLabel(sessionDur)}` : ""}
                {(service.extraMinutesPerPerson ?? 0) > 0 && service.pricePerPerson ? " · " : ""}
                {service.pricePerPerson ? `Se cobra por persona (×${people})` : ""}
              </p>
            )}
          </div>
        )}

        <label className="block space-y-1 text-sm">
          <span className="text-text-3">Notas (opcional)</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className={field} />
        </label>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {kind === "open" ? "Abrir horario" : kind === "block" ? "Bloquear" : target === "place" ? "Reservar" : "Agendar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
