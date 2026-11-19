"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEvents } from "@/components/use-events";
import { useNowMs } from "@/components/use-now";
import { isInProgress, isPendingResolution } from "@/lib/booking-now";
import {
  ChangeNoticeFields,
  changePayload,
  EMPTY_CHANGE,
  noticeProblem,
  type ChangeExtras,
} from "@/components/bookings/change-notice-fields";
import { ResolveBookingDialog, type ResolvableBooking } from "@/components/bookings/resolve-booking-dialog";
import type { ManualPaymentMethod } from "@/lib/payments-summary";
import { CalendarView, type CalExtraHour, type CalPlace, type CalProfessional, type CreatePayload } from "@/components/bookings/calendar-view";

/** 015 — Citas: lo agendado por el operador y por la IA, con sus acciones. */

type Booking = {
  id: string;
  kind: "session" | "block";
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  source: "manual" | "ai";
  scheduledAtUtc: string;
  durationMinutes: number;
  date: string;
  time: string;
  weekday: string;
  dayKey: string;
  startMinutes: number;
  contact: { id: string; name: string } | null;
  conversationId: string | null;
  connector: string | null;
  meetingLink: string | null;
  linkPending: boolean;
  isTest: boolean;
  notes: string | null;
  partySize?: number;
  companions?: string | null;
  serviceName: string | null;
  professional: { id: string; name: string } | null;
  location: { id: string; name: string } | null;
};

type Slot = { startUtc: string; label: string };

const STATUS_LABEL: Record<Booking["status"], string> = {
  agendada: "Agendada",
  realizada: "Realizada",
  no_show: "No asistió",
  cancelada: "Cancelada",
};

type StatusFilter = "todas" | Booking["status"];

const FILTER_CHIPS: { key: StatusFilter; label: string; tone: string }[] = [
  { key: "todas", label: "Todas", tone: "" },
  { key: "agendada", label: "Próximas", tone: "border-success-soft text-success-text" },
  { key: "realizada", label: "Realizadas", tone: "" },
  { key: "no_show", label: "No asistió", tone: "border-warning-soft text-warning-text" },
  { key: "cancelada", label: "Canceladas", tone: "border-danger-soft text-danger-text" },
];

// Caché de módulo: sobrevive a la navegación entre pestañas (Contactos → Agenda).
/** Ajustes opcionales del seguimiento de citas por resolver (Ajustes → Agenda); todo apagado por defecto. */
type BookingFlags = { closeFlow: boolean; pendingHighlight: boolean; canRegisterSale: boolean; currency: string };
const NO_FLAGS: BookingFlags = { closeFlow: false, pendingHighlight: false, canRegisterSale: false, currency: "MXN" };

const bookingsCache: {
  bookings: Booking[] | null;
  slots: Slot[];
  pros: CalProfessional[];
  flags: BookingFlags;
} = { bookings: null, slots: [], pros: [], flags: NO_FLAGS };

export function BookingsClient() {
  const [bookings, setBookings] = useState<Booking[] | null>(bookingsCache.bookings);
  const [slots, setSlots] = useState<Slot[]>(bookingsCache.slots);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Hora actual (se actualiza sola): marca «En curso» a las citas que están pasando ahora.
  const nowMs = useNowMs();
  const [flags, setFlags] = useState<BookingFlags>(bookingsCache.flags);
  /** Cita que se está resolviendo («se realizó»: cobro y cliente). Solo con el seguimiento encendido. */
  const [resolving, setResolving] = useState<Booking | null>(null);
  const [rescheduling, setRescheduling] = useState<string | null>(null);
  const [fStatus, setFStatus] = useState<StatusFilter>("todas");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** Doble confirmación: cancelar y mover una cita piden un segundo clic. */
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  // Motivo, mensaje al cliente y aviso de lo que se está cancelando o moviendo (una sola cita a la vez).
  const [extras, setExtras] = useState<ChangeExtras>(EMPTY_CHANGE);
  const [info, setInfo] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{ id: string; startUtc: string; label: string } | null>(null);
  /** Cambio de persona en curso: qué cita y a quién se le quiere pasar. */
  const [proPick, setProPick] = useState<{ id: string; proId: string } | null>(null);
  const [view, setView] = useState<"calendario" | "lista">("calendario");
  const [pros, setPros] = useState<CalProfessional[]>(bookingsCache.pros);
  /** Descanso general del negocio (min), para las citas sin persona asignada. */
  const [defaultRest, setDefaultRest] = useState(0);
  const [places, setPlaces] = useState<CalPlace[]>([]);
  const [extraHours, setExtraHours] = useState<CalExtraHour[]>([]);

  useEffect(() => {
    void refresh();
  }, []);

  // La agenda cambia también cuando agenda la IA: SSE mantiene la vista viva.
  useEvents({ onBookingUpdated: () => void refresh() });

  // Cada recurso pinta en cuanto llega: availability (la más lenta) ya no
  // bloquea el calendario, y la última carga se reusa al volver de otra pestaña.
  async function refresh() {
    const loadPros = async () => {
      const res = await fetch("/api/calendar/professionals").catch(() => null);
      if (res?.ok) {
        const data = (await res.json()) as {
          professionals: (CalProfessional & { active: boolean })[];
          defaultRestMinutes?: number;
        };
        setDefaultRest(data.defaultRestMinutes ?? 0);
        const active = data.professionals.filter((p) => p.active);
        bookingsCache.pros = active;
        setPros(active);
      }
    };
    const loadPlaces = async () => {
      const res = await fetch("/api/bookings/places").catch(() => null);
      if (res?.ok) setPlaces(((await res.json()) as { places: CalPlace[] }).places);
    };
    void loadPlaces();
    const loadExtra = async () => {
      const res = await fetch("/api/calendar/extra-hours").catch(() => null);
      if (res?.ok) setExtraHours(((await res.json()) as { extraHours: CalExtraHour[] }).extraHours);
    };
    void loadExtra();
    const loadBookings = async () => {
      const res = await fetch("/api/bookings").catch(() => null);
      if (res?.ok) {
        const data = (await res.json()) as { bookings: Booking[]; flags?: BookingFlags };
        bookingsCache.bookings = data.bookings;
        setBookings(data.bookings);
        bookingsCache.flags = data.flags ?? NO_FLAGS;
        setFlags(bookingsCache.flags);
      } else {
        setBookings((prev) => prev ?? []);
      }
    };
    const loadSlots = async () => {
      const res = await fetch("/api/calendar/availability?limit=12").catch(() => null);
      if (res?.ok) {
        const data = (await res.json()) as { slots: Slot[] };
        const top = data.slots.slice(0, 12);
        bookingsCache.slots = top;
        setSlots(top);
      }
    };
    await Promise.all([loadPros(), loadBookings(), loadSlots()]);
  }

  async function act(id: string, body: unknown) {
    setBusy(id);
    setError(null);
    setInfo(null);
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo completar la acción");
      return;
    }
    const done = (await res.json().catch(() => null)) as {
      notice?: { sent: boolean; reason?: string } | null;
    } | null;
    const verb = (body as { action?: string } | null)?.action === "cancel" ? "canceló" : "reprogramó";
    const problem = noticeProblem(done?.notice, verb);
    if (problem) setError(problem);
    else if (done?.notice?.sent) setInfo("Listo: se le avisó al cliente por su chat.");
    setRescheduling(null);
    setExtras(EMPTY_CHANGE);
    await refresh();
  }

  /** «Se realizó» con venta: marca la cita y registra el cobro y/o pasa al contacto a CLIENTE. Devuelve un mensaje si falló. */
  async function resolveWithSale(sale: {
    amountCents?: number;
    method?: ManualPaymentMethod;
    note?: string | null;
    leadItemId?: string | null;
    markClient?: boolean;
  }): Promise<string | null> {
    if (!resolving) return null;
    setBusy(resolving.id);
    const res = await fetch(`/api/bookings/${resolving.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "status", status: "realizada", sale }),
    }).catch(() => null);
    setBusy(null);
    const data = (await res?.json().catch(() => null)) as { error?: { message?: string }; sale?: { errors?: string[] } } | null;
    if (!res?.ok) return data?.error?.message ?? "No se pudo marcar la cita";
    setResolving(null);
    // La cita ya quedó marcada; si el cobro o el paso a CLIENTE fallaron, se dice cuál.
    if (data?.sale?.errors?.length) setError(`La cita quedó realizada, pero: ${data.sale.errors.join(" ")}`);
    await refresh();
    return null;
  }

  /** Devuelve el mensaje de error del servidor, o null si salió bien. */
  async function send(url: string, method: string, body: unknown): Promise<string | null> {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) {
      await refresh();
      return null;
    }
    const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
    return data?.error?.message ?? "No se pudo completar la acción";
  }

  const moveBooking = (id: string, day: string, time: string) =>
    send(`/api/bookings/${id}`, "PATCH", { action: "reschedule", day, time });

  const removeExtraHours = (id: string) => send(`/api/calendar/extra-hours/${id}`, "DELETE", undefined);

  const createFromCalendar = (p: CreatePayload) =>
    p.kind === "open"
      ? send("/api/calendar/extra-hours", "POST", {
          day: p.day,
          endDay: p.endDay && p.endDay > p.day ? p.endDay : undefined,
          startTime: p.startTime,
          endTime: p.endTime,
          professionalId: p.professionalId ?? null,
          locationId: p.locationId ?? null,
          notes: p.notes || null,
        })
      : send("/api/bookings", "POST", p.kind === "block"
      ? { kind: "block", day: p.day, time: p.time, durationMinutes: p.durationMinutes, allDay: p.allDay, endDay: p.endDay, notes: p.notes || null, locationId: p.locationId ?? null, professionalId: p.professionalId ?? null }
      : { kind: "session", day: p.day, time: p.time, contactId: p.contactId ?? null, newContact: p.newContact ?? null, professionalId: p.professionalId, serviceId: p.serviceId, locationId: p.locationId ?? null, durationMinutes: p.durationMinutes ?? null, partySize: p.partySize ?? null, companions: p.companions ?? null, notes: p.notes || null });

  async function remove(id: string) {
    setBusy(id);
    setError(null);
    const res = await fetch(`/api/bookings/${id}`, { method: "DELETE" }).catch(
      () => null
    );
    setBusy(null);
    setConfirmDelete(null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo borrar la cita");
      return;
    }
    await refresh();
  }

  const kpi = useMemo(
    () => ({
      total: bookings?.length ?? 0,
      agendada: bookings?.filter((b) => b.status === "agendada").length ?? 0,
      realizada: bookings?.filter((b) => b.status === "realizada").length ?? 0,
      cancelada: bookings?.filter((b) => b.status === "cancelada").length ?? 0,
    }),
    [bookings]
  );

  const filtered =
    fStatus === "todas"
      ? bookings ?? []
      : (bookings ?? []).filter((b) => b.status === fStatus);

  if (!bookings) return <p className="text-sm text-text-3">Cargando…</p>;

  const viewToggle = (
    <div className="inline-flex overflow-hidden rounded-md border">
        {(["calendario", "lista"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={cn(
              "px-4 py-1.5 text-sm",
              view === v ? "bg-accent font-semibold" : "hover:bg-accent"
            )}
          >
            {v === "calendario" ? "Calendario" : "Lista"}
          </button>
        ))}
    </div>
  );


  return (
    <div className="space-y-6">
      {error && <p className="text-sm text-destructive">{error}</p>}
      {info && <p role="status" className="text-sm text-success-text">{info}</p>}


      {view === "lista" && viewToggle}

      {view === "calendario" && (
        <CalendarView
          leading={viewToggle}
          bookings={bookings}
          professionals={pros}
          defaultRestMinutes={defaultRest}
          places={places}
          busy={busy}
          onAct={(id, body) => void act(id, body)}
          onOpenList={() => setView("lista")}
          onMove={moveBooking}
          onCreate={createFromCalendar}
          extraHours={extraHours}
          onRemoveExtra={removeExtraHours}
          flags={flags}
          onResolve={(id) => setResolving(bookings?.find((x) => x.id === id) ?? null)}
        />
      )}

      {resolving && (
        <ResolveBookingDialog
          booking={resolving as ResolvableBooking}
          currency={flags.currency}
          canRegisterSale={flags.canRegisterSale}
          busy={busy === resolving.id}
          onClose={() => setResolving(null)}
          onConfirm={resolveWithSale}
        />
      )}

      {view === "lista" && (
      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Total", value: kpi.total, tone: "" },
            {
              label: "Próximas",
              value: kpi.agendada,
              tone: "border-success-soft text-success-text",
            },
            { label: "Realizadas", value: kpi.realizada, tone: "" },
            {
              label: "Canceladas",
              value: kpi.cancelada,
              tone: "border-danger-soft text-danger-text",
            },
          ].map((k) => (
            <div
              key={k.label}
              className={cn("rounded-lg border bg-card p-4 text-center", k.tone)}
            >
              <p className="text-xs font-semibold uppercase tracking-wide">
                {k.label}
              </p>
              <p className="mt-1 text-3xl font-bold">{k.value}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Estado:</span>
          {FILTER_CHIPS.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFStatus(c.key)}
              className={cn(
                "rounded-md border px-3 py-1 text-sm",
                c.tone,
                fStatus === c.key ? "bg-accent font-semibold" : "hover:bg-accent"
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 && (
          <p className="text-sm text-text-3">
            {bookings.length === 0
              ? "Todavía no hay nada agendado. Configura tu horario en Ajustes → Agenda para empezar a recibir citas."
              : "No hay citas en este estado."}
          </p>
        )}
        <ul className="divide-y rounded-md border">
          {filtered.map((b) => (
            <li
              key={b.id}
              className={cn("space-y-2 p-3", flags.pendingHighlight && isPendingResolution(b, nowMs) && "booking-pending")}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">
                  {b.weekday} {b.date} · {b.time}
                </span>
                <span className="text-xs text-text-3">
                  {b.durationMinutes} min
                </span>
                <Badge
                  variant={b.status === "cancelada" ? "secondary" : "default"}
                >
                  {STATUS_LABEL[b.status]}
                </Badge>
                {isInProgress(b, nowMs) && (
                  <Badge variant="default" className="booking-live">
                    En curso
                  </Badge>
                )}
                {flags.pendingHighlight && isPendingResolution(b, nowMs) && (
                  <Badge variant="warning">Por resolver</Badge>
                )}
                {b.kind === "block" ? (
                  <Badge variant="secondary">Bloqueo</Badge>
                ) : (
                  <Badge variant="secondary">
                    {b.source === "ai" ? "Agendó la IA" : "Manual"}
                  </Badge>
                )}
                {b.isTest && <Badge variant="secondary">Prueba</Badge>}
                {b.linkPending && b.status !== "cancelada" && (
                  <Badge variant="secondary">Sin enlace</Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-sm text-text-3">
                {b.contact && (
                  <a
                    href={b.conversationId ? `/comunicacion/bandeja?conversation=${b.conversationId}` : `/comunicacion/bandeja?contact=${b.contact.id}`}
                    className="font-medium text-brand-text hover:underline"
                  >
                    {b.contact.name}
                  </a>
                )}
                {b.serviceName && <span>· {b.serviceName}</span>}
                {b.professional && (
                  <span className="font-medium text-foreground">
                    · con {b.professional.name}
                  </span>
                )}
                {b.location && (
                  <span className="font-medium text-foreground">
                    · lugar: {b.location.name}
                  </span>
                )}
                {b.meetingLink && (
                  <a
                    href={b.meetingLink}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-brand-text hover:underline"
                  >
                    Enlace de la reunión
                  </a>
                )}
                {b.notes && <span>{b.notes}</span>}
              </div>

              {/* El proveedor falló al crear la reunión. La cita existe; lo
                  único que falta es el enlace, y se reintenta desde aquí — sin
                  esto, un hipo del proveedor sería una pérdida silenciosa. */}
              {b.linkPending && b.status !== "cancelada" && (
                <div className="flex flex-wrap items-center gap-2 rounded-sm bg-subtle p-2">
                  <span className="text-sm text-text-2">
                    Esta cita quedó sin enlace: el proveedor no respondió.
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy === b.id}
                    onClick={() => act(b.id, { action: "retry_link" })}
                  >
                    Reintentar enlace
                  </Button>
                </div>
              )}

              {b.status === "agendada" && (
                <div className="flex flex-wrap gap-2">
                  {/* Un bloqueo no se "realiza" ni tiene quien falte: solo se
                      mueve o se quita. */}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy === b.id}
                    onClick={() =>
                      setRescheduling((r) => (r === b.id ? null : b.id))
                    }
                  >
                    Reprogramar
                  </Button>
                  {b.kind === "session" && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy === b.id}
                        onClick={() =>
                          flags.closeFlow ? setResolving(b) : act(b.id, { action: "status", status: "realizada" })
                        }
                      >
                        Realizada
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy === b.id}
                        onClick={() =>
                          act(b.id, { action: "status", status: "no_show" })
                        }
                      >
                        No asistió
                      </Button>
                    </>
                  )}
                  {confirmCancel === b.id ? (
                    <>
                      <span className="text-sm text-text-3">
                        {b.kind === "block" ? "¿Quitar este bloqueo?" : "¿Cancelar esta cita? Se avisará en el calendario conectado."}
                      </span>
                      <ChangeNoticeFields
                        idPrefix={`list-cancel-${b.id}`}
                        value={extras}
                        onChange={setExtras}
                        canNotify={b.kind === "session" && Boolean(b.contact)}
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy === b.id}
                        onClick={() => {
                          setConfirmCancel(null);
                          void act(b.id, {
                            action: "cancel",
                            ...changePayload(extras, b.kind === "session" && Boolean(b.contact)),
                          });
                        }}
                      >
                        {b.kind === "block" ? "Sí, quitar" : "Sí, cancelar cita"}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy === b.id} onClick={() => setConfirmCancel(null)}>
                        No, conservar
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === b.id}
                      onClick={() => setConfirmCancel(b.id)}
                    >
                      {b.kind === "block" ? "Quitar bloqueo" : "Cancelar"}
                    </Button>
                  )}
                </div>
              )}

              {b.status !== "agendada" && (
                <div className="flex flex-wrap items-center gap-2">
                  {confirmDelete === b.id ? (
                    <>
                      <span className="text-sm text-text-3">
                        ¿Borrar esta cita para siempre?
                      </span>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy === b.id}
                        onClick={() => remove(b.id)}
                      >
                        Sí, borrar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy === b.id}
                        onClick={() => setConfirmDelete(null)}
                      >
                        Cancelar
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === b.id}
                      onClick={() => setConfirmDelete(b.id)}
                    >
                      Borrar
                    </Button>
                  )}
                </div>
              )}

              {rescheduling === b.id && (
                <div className="space-y-1 rounded-sm bg-subtle p-2">
                  {/* Cambiar de persona (misma hora). El servidor aplica las reglas de siempre: que esa persona dé el
                      servicio, esté en su horario, libre y que haya silla; si algo falla, lo dice aquí abajo. */}
                  {b.kind === "session" && !b.location && b.professional && pros.filter((p) => p.id !== b.professional?.id).length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-b pb-2">
                      <label htmlFor={`pro-${b.id}`} className="text-sm">
                        Pasar la cita a otra persona (misma hora):
                      </label>
                      <select
                        id={`pro-${b.id}`}
                        className="h-8 rounded-md border border-border-strong bg-background px-2 text-sm"
                        value={proPick?.id === b.id ? proPick.proId : ""}
                        onChange={(e) => setProPick(e.target.value ? { id: b.id, proId: e.target.value } : null)}
                      >
                        <option value="">Elige quién la atiende</option>
                        {pros
                          .filter((p) => p.id !== b.professional?.id)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                      <Button
                        size="sm"
                        disabled={busy === b.id || proPick?.id !== b.id}
                        onClick={() => {
                          const pick = proPick;
                          if (!pick || pick.id !== b.id) return;
                          setProPick(null);
                          void act(b.id, {
                            action: "reschedule",
                            professionalId: pick.proId,
                            ...changePayload(extras, Boolean(b.contact)),
                          });
                        }}
                      >
                        Pasar la cita
                      </Button>
                    </div>
                  )}
                  {slots.length === 0 && (
                    <p className="text-sm text-text-3">
                      No hay huecos libres para mover esta cita.
                    </p>
                  )}
                  {pendingMove?.id === b.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm">¿Mover la cita a <strong>{pendingMove.label}</strong>?</span>
                      <ChangeNoticeFields
                        idPrefix={`list-move-${b.id}`}
                        value={extras}
                        onChange={setExtras}
                        canNotify={b.kind === "session" && Boolean(b.contact)}
                      />
                      <Button
                        size="sm"
                        disabled={busy === b.id}
                        onClick={() => {
                          const m = pendingMove;
                          setPendingMove(null);
                          void act(b.id, {
                            action: "reschedule",
                            startUtc: m.startUtc,
                            ...changePayload(extras, b.kind === "session" && Boolean(b.contact)),
                          });
                        }}
                      >
                        Sí, reprogramar
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy === b.id} onClick={() => setPendingMove(null)}>
                        No
                      </Button>
                    </div>
                  ) : (
                    slots.map((s) => (
                      <button
                        key={s.startUtc}
                        type="button"
                        disabled={busy === b.id}
                        onClick={() => setPendingMove({ id: b.id, startUtc: s.startUtc, label: s.label })}
                        className="block w-full rounded-sm px-2 py-1 text-left text-sm hover:bg-accent"
                      >
                        {s.label}
                      </button>
                    ))
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      )}
    </div>
  );
}
