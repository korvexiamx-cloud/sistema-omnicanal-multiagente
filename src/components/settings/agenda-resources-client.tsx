"use client";
import { OperatorText } from "@/components/operator-provider";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { LocationAgendaPanel } from "@/components/settings/location-agenda-panel";
import { GoogleCalendarCard } from "@/components/settings/google-calendar-card";
import { LocationDetails } from "@/components/settings/location-details";
import { SendPreviewPanel } from "@/components/settings/send-preview-panel";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/**
 * Equipo → Miembros: las UBICACIONES del negocio (dirección, mapa, horario de apertura, renta por hora). Los
 * servicios viven en el Catálogo y el horario de cada persona en su perfil (Agenda y horario).
 */

type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
type Interval = { start: string; end: string };
type WeeklyHours = Partial<Record<DayKey, Interval[]>>;

/** Sucursal (021) — negocios con más de una dirección. */
type Location = {
  id: string;
  name: string;
  address: string | null;
  description: string | null;
  features: string[];
  capacity: number | null;
  pricingNote: string | null;
  googleMapsUrl: string | null;
  appleMapsUrl: string | null;
  bookable: boolean;
  rentalMinutes: number[];
  rentalStepMinutes: number;
  hourlyPriceCents: number | null;
  priceCurrency: string;
  weeklyHours: WeeklyHours | null;
  /** Atenciones al mismo tiempo que admite el lugar (sillón, cabina…); null = sin límite. */
  maxConcurrent: number | null;
  active: boolean;
};

const DAYS: { key: DayKey; label: string }[] = [
  { key: "mon", label: "Lun" },
  { key: "tue", label: "Mar" },
  { key: "wed", label: "Mié" },
  { key: "thu", label: "Jue" },
  { key: "fri", label: "Vie" },
  { key: "sat", label: "Sáb" },
  { key: "sun", label: "Dom" },
];

const DEFAULT_INTERVAL: Interval = { start: "09:00", end: "18:00" };

/** "Lun–Vie 09:00–18:00 · Sáb 09:00–13:00": días seguidos con el mismo horario se juntan. */
function summarizeHours(h: WeeklyHours): string {
  const parts: string[] = [];
  let i = 0;
  const key = (d: DayKey) => (h[d] ?? []).map((iv) => `${iv.start}–${iv.end}`).join(", ");
  while (i < DAYS.length) {
    const day = DAYS[i]!;
    const k = key(day.key);
    if (!k) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < DAYS.length && key(DAYS[j + 1]!.key) === k) j++;
    const last = DAYS[j]!;
    parts.push(`${i === j ? day.label : `${day.label}–${last.label}`} ${k}`);
    i = j + 1;
  }
  return parts.length ? parts.join(" · ") : "Sin horario (no atiende)";
}

export function AgendaResourcesClient({ section }: { section: "catalog" }) {
  const [locations, setLocations] = useState<Location[]>([]);
  const [maxLocations, setMaxLocations] = useState<number | null>(null);
  const [locName, setLocName] = useState("");
  const [locAddress, setLocAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [openLocHours, setOpenLocHours] = useState<string | null>(null);
  const [openLocAgenda, setOpenLocAgenda] = useState<string | null>(null);
  // Sube al cambiar fotos o detalles del lugar: la vista previa de envío se vuelve a pedir.
  const [previewNonce, setPreviewNonce] = useState(0);

  const refetch = useCallback(async () => {
    const l = await fetch("/api/calendar/locations")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (l) {
      setLocations(l.locations);
      setMaxLocations(typeof l.maxLocations === "number" ? l.maxLocations : null);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function send(url: string, method: string, body?: unknown): Promise<boolean> {
    setError(null);
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      // Cambio de horario que deja citas fuera: se lista y se pide confirmar (las citas nunca se borran).
      if (res?.status === 409 && b?.error?.code === "booking_conflicts" && Array.isArray(b.conflicts)) {
        const list = (b.conflicts as { contactName: string | null; label: string }[])
          .slice(0, 8)
          .map((c) => `• ${c.label}${c.contactName ? ` — ${c.contactName}` : ""}`)
          .join("\n");
        if (
          await confirmDialog(
            `${b.error.message}\n\n${list}${b.conflicts.length > 8 ? "\n…" : ""}\n\n¿Guardar de todos modos?`
          )
        ) {
          return send(url, method, { ...(body as object), confirm: true });
        }
        return false;
      }
      setError(b?.error?.message ?? "No se pudo guardar");
      return false;
    }
    return true;
  }

  async function addLocation() {
    if (!locName.trim()) return;
    if (
      await send("/api/calendar/locations", "POST", {
        name: locName,
        address: locAddress.trim() || undefined,
      })
    ) {
      setLocName("");
      setLocAddress("");
      void refetch();
    }
  }

  async function patchLocation(id: string, body: Record<string, unknown>) {
    if (await send(`/api/calendar/locations/${id}`, "PATCH", body)) void refetch();
  }

  async function removeLocation(l: Location) {
    if (
      !await confirmDialog(
        `¿Eliminar la ubicación ${l.name}? Los agentes que tenía quedan sin ubicación, no se borran.`
      )
    )
      return;
    if (await send(`/api/calendar/locations/${l.id}`, "DELETE")) void refetch();
  }

  function setLocHours(l: Location, weeklyHours: WeeklyHours | null) {
    setLocations((prev) => prev.map((x) => (x.id === l.id ? { ...x, weeklyHours } : x)));
  }

  function toggleLocDay(l: Location, day: DayKey) {
    const base: WeeklyHours = { ...(l.weeklyHours ?? {}) };
    if (base[day]?.length) delete base[day];
    else base[day] = [{ ...DEFAULT_INTERVAL }];
    setLocHours(l, base);
  }

  function setLocInterval(l: Location, day: DayKey, i: number, next: Partial<Interval>) {
    const list = [...(l.weeklyHours?.[day] ?? [])];
    if (!list[i]) return;
    list[i] = { ...list[i]!, ...next };
    setLocHours(l, { ...(l.weeklyHours ?? {}), [day]: list });
  }

  return (
    <div className="space-y-4">
      {section === "catalog" && (
      <CollapsibleCard
        title="Ubicaciones"
        summary={maxLocations === null ? `${locations.length} · sin límite` : `${locations.length} de ${maxLocations}`}
        description="Los lugares donde se atiende: sucursal, salón, sala, aula, oficina… Cada uno tiene su propio horario de apertura, independiente de la gente: un agente solo atiende cuando trabaja y su ubicación está abierta. Es opcional — sin ninguna, todo funciona con la agenda de cada agente. Cada agente se asigna a su ubicación en Agenda de cada agente."
      >
          {locations.map((l) => (
            <div key={l.id} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  defaultValue={l.name}
                  className="h-8 max-w-[14rem]"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v && v !== l.name) void patchLocation(l.id, { name: v });
                  }}
                />
                <Input
                  defaultValue={l.address ?? ""}
                  placeholder="Dirección (opcional)"
                  className="h-8 max-w-xs"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v !== (l.address ?? "")) void patchLocation(l.id, { address: v || null });
                  }}
                />
                <button
                  type="button"
                  className="text-xs text-brand-text hover:underline"
                  onClick={() => setOpenLocHours(openLocHours === l.id ? null : l.id)}
                >
                  {l.weeklyHours ? `Abre: ${summarizeHours(l.weeklyHours)}` : "Horario de apertura: sin límite"} ·{" "}
                  {openLocHours === l.id ? "ocultar horario" : "editar horario"}
                </button>
                <button
                  type="button"
                  className="text-xs text-brand-text hover:underline"
                  onClick={() => setOpenLocAgenda(openLocAgenda === l.id ? null : l.id)}
                >
                  {openLocAgenda === l.id ? "Ocultar agenda" : "Agenda"}
                </button>
                <label className="ml-auto flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={l.active}
                    onChange={(e) => void patchLocation(l.id, { active: e.target.checked })}
                  />
                  Activa
                </label>
                <Button variant="ghost" size="icon" aria-label="Eliminar ubicación" onClick={() => void removeLocation(l)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <label htmlFor={`conc-${l.id}`} className="font-medium">
                  Atenciones al mismo tiempo
                </label>
                <Select
                  id={`conc-${l.id}`}
                  className="h-8 w-40"
                  value={l.maxConcurrent ? String(l.maxConcurrent) : ""}
                  onChange={(e) => void patchLocation(l.id, { maxConcurrent: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">Sin límite</option>
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? "1 a la vez" : `${n} a la vez`}
                    </option>
                  ))}
                </Select>
                <span className="text-xs text-text-3">
                  Para sillones, cabinas, rampas… Con un número, nunca hay más citas encimadas aquí, sin importar quién las atienda.
                  Sin límite, cada persona atiende en su propia agenda (como siempre).
                </span>
              </div>

              {openLocHours === l.id && (
                <div className="mt-3 space-y-3 rounded-md border bg-muted/30 p-3">
                  <p className="text-sm font-semibold">Horario de apertura de {l.name}</p>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={l.weeklyHours !== null}
                      onChange={(e) =>
                        setLocHours(l, e.target.checked ? { mon: [{ ...DEFAULT_INTERVAL }], tue: [{ ...DEFAULT_INTERVAL }], wed: [{ ...DEFAULT_INTERVAL }], thu: [{ ...DEFAULT_INTERVAL }], fri: [{ ...DEFAULT_INTERVAL }] } : null)
                      }
                    />
                    Esta ubicación tiene horario de apertura propio (si no, no limita a nadie)
                  </label>
                  <p className="text-xs text-text-3">
                    Sin horario de apertura el lugar no limita a nadie: cada persona atiende en el suyo. Con horario, la gente de este lugar
                    solo atiende dentro de esas horas (si el horario de la persona es más largo, se recorta al del lugar).
                  </p>
                  {l.weeklyHours &&
                    DAYS.map((d) => {
                      const list = l.weeklyHours?.[d.key] ?? [];
                      return (
                        <div key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <button
                            type="button"
                            onClick={() => toggleLocDay(l, d.key)}
                            className={cn(
                              "w-14 rounded-sm px-2 py-1 text-left text-sm font-medium",
                              list.length ? "bg-brand-tint text-brand-text" : "text-text-3 hover:bg-accent"
                            )}
                          >
                            {d.label}
                          </button>
                          {list.length === 0 && <span className="text-sm text-text-3">Libre</span>}
                          {list.map((iv, i) => (
                            <span key={i} className="mr-3 flex items-center gap-2">
                              <Input
                                type="time"
                                value={iv.start}
                                onChange={(e) => setLocInterval(l, d.key, i, { start: e.target.value })}
                                className="h-9 w-36"
                              />
                              <span className="text-text-3">a</span>
                              <Input
                                type="time"
                                value={iv.end}
                                onChange={(e) => setLocInterval(l, d.key, i, { end: e.target.value })}
                                className="h-9 w-36"
                              />
                            </span>
                          ))}
                        </div>
                      );
                    })}
                  <Button size="sm" onClick={() => void patchLocation(l.id, { weeklyHours: l.weeklyHours })}>
                    Guardar horario
                  </Button>
                </div>
              )}

              {openLocAgenda === l.id && <LocationAgendaPanel locationId={l.id} />}

              <div className="mt-3">
                <GoogleCalendarCard kind="loc" id={l.id} />
              </div>

              <LocationDetails
                location={l}
                onChanged={() => {
                  setPreviewNonce((n) => n + 1);
                  void refetch();
                }}
              />

              <SendPreviewPanel
                endpoint={`/api/calendar/locations/${l.id}/preview`}
                refreshKey={`${previewNonce}|${l.name}|${l.address ?? ""}|${l.active}`}
                title="Vista previa: cómo se ve al enviar este lugar"
              />

            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Input
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
              placeholder="Ubicación, p. ej. Sucursal Centro, Sala 1, Salón 1"
              className="max-w-xs"
            />
            <Input
              value={locAddress}
              onChange={(e) => setLocAddress(e.target.value)}
              placeholder="Dirección (opcional)"
              className="max-w-xs"
            />
            <Button
              variant="outline"
              disabled={!locName.trim() || (maxLocations !== null && locations.length >= maxLocations)}
              onClick={() => void addLocation()}
            >
              Agregar ubicación
            </Button>
            {maxLocations !== null && locations.length >= maxLocations && (
              <p className="w-full text-xs text-text-3">
                Llegaste al límite de tu plan ({maxLocations}<OperatorText text="). Pide a {operador} que lo amplíe para agregar más." />
              </p>
            )}
          </div>
      </CollapsibleCard>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
