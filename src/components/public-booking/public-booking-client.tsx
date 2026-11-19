"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { PublicDay, PublicOptions } from "@/server/agenda/public-booking";

type Done = { label: string; calendarUrl: string; professionalName: string | null; serviceName: string | null };

const field =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";
const chip = (on: boolean) =>
  `rounded-lg border px-3 py-2 text-sm transition-colors ${
    on ? "border-ring bg-primary text-primary-foreground" : "border-border bg-background hover:bg-accent"
  }`;

/**
 * Reserva pública: el cliente elige servicio, persona (opcional), día y hora, deja nombre y teléfono y listo.
 * Los horarios salen de la misma disponibilidad real del calendario; si uno se ocupa mientras tanto, se avisa y
 * se recargan los huecos.
 */
export function PublicBookingClient({ linkKey, options }: { linkKey: string; options: PublicOptions }) {
  const base = `/api/public/booking/${encodeURIComponent(linkKey)}`;
  const [serviceId, setServiceId] = useState<string | null>(options.services.length === 1 ? options.services[0]!.id : null);
  const [professionalId, setProfessionalId] = useState<string | null>(null);
  const [days, setDays] = useState<PublicDay[] | null>(null);
  const [dayIso, setDayIso] = useState<string | null>(null);
  const [startUtc, setStartUtc] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const needsService = options.services.length > 0;
  const service = options.services.find((s) => s.id === serviceId) ?? null;
  const pros = useMemo(
    () =>
      options.professionals.filter((p) => !service || service.professionalIds.length === 0 || service.professionalIds.includes(p.id)),
    [options.professionals, service]
  );
  const ready = !needsService || serviceId !== null;

  const loadSlots = useCallback(async () => {
    if (!ready) return;
    setDays(null);
    setStartUtc(null);
    const qs = new URLSearchParams();
    if (serviceId) qs.set("serviceId", serviceId);
    if (professionalId) qs.set("professionalId", professionalId);
    try {
      const res = await fetch(`${base}/slots?${qs}`, { cache: "no-store" });
      const data = res.ok ? ((await res.json()) as { days: PublicDay[] }) : { days: [] };
      setDays(data.days);
      setDayIso((cur) => (data.days.some((d) => d.dayIso === cur) ? cur : data.days[0]?.dayIso ?? null));
    } catch {
      setDays([]);
    }
  }, [base, ready, serviceId, professionalId]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  const day = days?.find((d) => d.dayIso === dayIso) ?? null;
  const canSend = ready && startUtc !== null && name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 7 && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSend || !startUtc) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, startUtc, serviceId, professionalId, notes: notes || null, website }),
      });
      const data = (await res.json().catch(() => null)) as (Done & { error?: { code: string; message: string } }) | null;
      if (res.ok && data) {
        setDone(data);
        return;
      }
      setError(data?.error?.message ?? "No se pudo reservar. Intenta de nuevo.");
      if (data?.error?.code === "slot_taken") void loadSlots();
    } catch {
      setError("No hay conexión. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-background p-6 text-center shadow-sm">
        <h1 className="text-xl font-semibold">¡Listo, tu cita quedó agendada!</h1>
        <p className="mt-3 text-sm">{done.label}</p>
        {done.serviceName && <p className="text-sm text-muted-foreground">{done.serviceName}</p>}
        {done.professionalName && <p className="text-sm text-muted-foreground">Con {done.professionalName}</p>}
        <p className="mt-3 text-sm text-muted-foreground">Si necesitas cambiarla, escríbenos.</p>
        {done.calendarUrl && (
          <a href={done.calendarUrl} className="mt-5 inline-block rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground">
            Agregar a mi calendario
          </a>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="relative mx-auto max-w-xl space-y-6 rounded-2xl border border-border bg-background p-6 shadow-sm">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{options.businessName}</p>
        <h1 className="mt-1 text-2xl font-semibold">{options.title}</h1>
        {options.intro && <p className="mt-2 text-sm text-muted-foreground">{options.intro}</p>}
      </header>

      {needsService && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">1. ¿Qué necesitas?</h2>
          <div className="flex flex-wrap gap-2">
            {options.services.map((s) => (
              <button
                key={s.id}
                type="button"
                className={chip(s.id === serviceId)}
                onClick={() => {
                  setServiceId(s.id);
                  setProfessionalId(null);
                }}
              >
                {s.name} · {s.durationMinutes} min
              </button>
            ))}
          </div>
        </section>
      )}

      {ready && pros.length > 1 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">¿Con quién?</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chip(professionalId === null)} onClick={() => setProfessionalId(null)}>
              Cualquiera
            </button>
            {pros.map((p) => (
              <button key={p.id} type="button" className={chip(p.id === professionalId)} onClick={() => setProfessionalId(p.id)}>
                {p.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {ready && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">{needsService ? "2. " : "1. "}Elige día y hora</h2>
          {days === null ? (
            <p className="text-sm text-muted-foreground">Buscando horarios…</p>
          ) : days.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay horarios disponibles por ahora. Escríbenos por WhatsApp.</p>
          ) : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {days.map((d) => (
                  <button
                    key={d.dayIso}
                    type="button"
                    className={`${chip(d.dayIso === dayIso)} shrink-0`}
                    onClick={() => {
                      setDayIso(d.dayIso);
                      setStartUtc(null);
                    }}
                  >
                    {d.dayLabel}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {day?.slots.map((s) => (
                  <button key={s.startUtc} type="button" className={chip(s.startUtc === startUtc)} onClick={() => setStartUtc(s.startUtc)}>
                    {s.time}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Horario de {options.timezone}</p>
            </>
          )}
        </section>
      )}

      {ready && startUtc && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">{needsService ? "3. " : "2. "}Tus datos</h2>
          <input className={field} placeholder="Nombre" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <input
            className={field}
            placeholder="WhatsApp con código de país (ej. 18095551234)"
            inputMode="tel"
            autoComplete="tel"
            maxLength={20}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <textarea className={field} placeholder="Notas (opcional)" rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
          {/* Señuelo anti-bots: fuera de la vista y del teclado. */}
          <input
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="absolute left-[-9999px] h-0 w-0 opacity-0"
            name="website"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={!canSend}
            className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Reservando…" : "Confirmar cita"}
          </button>
        </section>
      )}
    </form>
  );
}
