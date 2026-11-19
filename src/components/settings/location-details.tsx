"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MAX_FEATURES } from "@/lib/map-links";
import type { LocationMediaDto } from "@/server/agenda/location-media";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type LocationInfo = {
  id: string;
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
};

const MAX_MEDIA = 12;
const DURATION_CHOICES = [30, 60, 90, 120, 150, 180, 240];
const STEP_CHOICES = [15, 30, 60, 90, 120];
const fmtMin = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`);

/**
 * Detalles de un lugar: descripción, características, aforo, tarifas, enlaces
 * de Google Maps / Mapas de Apple y fotos o videos. Sirve para sucursales,
 * salones, salas o cualquier lugar que el negocio muestre o rente. Cada campo
 * se guarda al salir de él.
 */
export function LocationDetails({ location, onChanged }: { location: LocationInfo; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [feature, setFeature] = useState("");
  const filled =
    [location.description, location.pricingNote, location.googleMapsUrl, location.appleMapsUrl].some(Boolean) ||
    location.features.length > 0 ||
    location.bookable;

  async function patch(body: Record<string, unknown>): Promise<boolean> {
    setError(null);
    setSaved(false);
    const res = await fetch(`/api/calendar/locations/${location.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      setError(b?.error?.message ?? "No se pudo guardar");
      return false;
    }
    setSaved(true);
    onChanged();
    return true;
  }

  const addFeature = () => {
    const v = feature.trim();
    if (!v || location.features.includes(v) || location.features.length >= MAX_FEATURES) return setFeature("");
    setFeature("");
    void patch({ features: [...location.features, v] });
  };

  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <button type="button" className="text-xs font-medium text-brand-text hover:underline" onClick={() => setOpen((o) => !o)}>
        {open ? "Ocultar detalles del lugar" : filled ? "Detalles del lugar (descripción, mapas, fotos…) · editar" : "Agregar detalles del lugar (descripción, mapas, fotos…)"}
      </button>

      {open && (
        <div className="space-y-4">
          <label className="block space-y-1 text-xs font-medium">
            Descripción
            <Textarea
              rows={3}
              maxLength={2000}
              defaultValue={location.description ?? ""}
              placeholder="Cómo es el lugar, qué incluye, reglas de uso…"
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (location.description ?? "")) void patch({ description: v || null });
              }}
            />
          </label>

          <div className="space-y-1.5">
            <p className="text-xs font-medium">Características</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {location.features.map((f) => (
                <span key={f} className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-[3px] text-xs">
                  {f}
                  <button type="button" aria-label={`Quitar ${f}`} className="text-text-3 hover:text-foreground" onClick={() => void patch({ features: location.features.filter((x) => x !== f) })}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <Input
                className="h-7 w-56 text-xs"
                value={feature}
                maxLength={60}
                placeholder="Ej.: Pasto sintético, Iluminación LED…"
                onChange={(e) => setFeature(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addFeature();
                  }
                }}
                onBlur={addFeature}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-medium">
              Capacidad (personas)
              <Input
                type="number"
                min={1}
                className="w-32"
                defaultValue={location.capacity ?? ""}
                placeholder="Sin dato"
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  const n = v === "" ? null : Math.floor(Number(v));
                  if (n !== null && (!Number.isFinite(n) || n < 1)) return setError("La capacidad debe ser 1 o más");
                  if (n !== location.capacity) void patch({ capacity: n });
                }}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              Tarifas o condiciones (opcional)
              <Textarea
                rows={2}
                maxLength={1000}
                defaultValue={location.pricingNote ?? ""}
                placeholder="Ej.: $600 por hora, mínimo 1 hora. Anticipo del 50%."
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v !== (location.pricingNote ?? "")) void patch({ pricingNote: v || null });
                }}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <MapField label="Google Maps" placeholder="https://maps.app.goo.gl/…" value={location.googleMapsUrl} onSave={(v) => patch({ googleMapsUrl: v })} />
            <MapField label="Mapas de Apple" placeholder="https://maps.apple.com/?…" value={location.appleMapsUrl} onSave={(v) => patch({ appleMapsUrl: v })} />
          </div>

          <RentalSettings location={location} patch={patch} />

          <LocationMedia locationId={location.id} />

          {error && <p className="text-xs text-destructive">{error}</p>}
          {saved && !error && <p className="text-xs text-brand-text">Guardado</p>}
        </div>
      )}
    </div>
  );
}

function MapField({
  label,
  placeholder,
  value,
  onSave,
}: {
  label: string;
  placeholder: string;
  value: string | null;
  onSave: (v: string | null) => Promise<boolean>;
}) {
  return (
    <label className="block space-y-1 text-xs font-medium">
      <span className="flex items-center gap-1.5">
        {label}
        {value && (
          <a href={value} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 font-normal text-brand-text hover:underline">
            Abrir <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </span>
      <Input
        type="url"
        defaultValue={value ?? ""}
        placeholder={placeholder}
        maxLength={500}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v !== (value ?? "")) void onSave(v || null);
        }}
      />
    </label>
  );
}

function LocationMedia({ locationId }: { locationId: string }) {
  const [media, setMedia] = useState<LocationMediaDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/calendar/locations/${locationId}/media`).catch(() => null);
    if (res?.ok) setMedia(((await res.json()) as { media: LocationMediaDto[] }).media);
  }, [locationId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    for (const file of Array.from(files)) {
      const res = await fetch(`/api/calendar/locations/${locationId}/media`, { method: "POST", body: file }).catch(() => null);
      if (!res?.ok) {
        const b = await res?.json().catch(() => null);
        setError(b?.error?.message ?? `No se pudo subir ${file.name}`);
        break;
      }
    }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    void load();
  }

  async function remove(m: LocationMediaDto) {
    if (!await confirmDialog("¿Quitar este archivo?")) return;
    const res = await fetch(`/api/calendar/locations/${locationId}/media/${m.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError("No se pudo quitar el archivo");
    void load();
  }

  async function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= media.length) return;
    const ids = media.map((m) => m.id);
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    const res = await fetch(`/api/calendar/locations/${locationId}/media/order`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => null);
    if (res?.ok) setMedia(((await res.json()) as { media: LocationMediaDto[] }).media);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium">Fotos y videos</p>
        <p className="text-xs text-text-3">
          El primero es el principal. {media.length}/{MAX_MEDIA}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {media.map((m, i) => (
          <div key={m.id} className="group relative h-24 w-24 overflow-hidden rounded-md border bg-subtle">
            {m.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.url} alt="" className="h-full w-full object-cover" loading="lazy" />
            ) : (
              <video src={m.url} className="h-full w-full object-cover" muted preload="metadata" />
            )}
            {i === 0 && <span className="absolute bottom-0 left-0 rounded-tr-md bg-brand px-1.5 py-0.5 text-xs font-semibold text-brand-fg uppercase">Principal</span>}
            {m.kind === "video" && <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-xs text-white">Video</span>}
            <div className="absolute right-0.5 top-0.5 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              {i > 0 && (
                <button type="button" aria-label="Mover antes" className="rounded bg-black/60 p-0.5 text-white" onClick={() => void move(i, -1)}>
                  <ArrowLeft className="h-3 w-3" />
                </button>
              )}
              {i < media.length - 1 && (
                <button type="button" aria-label="Mover después" className="rounded bg-black/60 p-0.5 text-white" onClick={() => void move(i, 1)}>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
              <button type="button" aria-label="Quitar" className="rounded bg-black/60 p-0.5 text-white" onClick={() => void remove(m)}>
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        ))}
        {media.length < MAX_MEDIA && (
          <Button type="button" variant="outline" className="h-24 w-24 flex-col gap-1 text-xs" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" />
            {busy ? "Subiendo…" : "Agregar"}
          </Button>
        )}
        <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => void upload(e.target.files)} />
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/**
 * Reserva directa del lugar (salones, salones, salas…): el cliente reserva el
 * LUGAR a una hora y por un tiempo, sin que intervenga ninguna persona.
 */
function RentalSettings({ location, patch }: { location: LocationInfo; patch: (body: Record<string, unknown>) => Promise<boolean> }) {
  const toggleMinutes = (m: number) => {
    const has = location.rentalMinutes.includes(m);
    const next = has ? location.rentalMinutes.filter((x) => x !== m) : [...location.rentalMinutes, m].sort((a, b) => a - b);
    if (next.length === 0) return; // siempre al menos una duración
    void patch({ rentalMinutes: next });
  };
  return (
    <div className="space-y-3 rounded-md border bg-muted/30 p-3">
      <label className="flex items-start gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4"
          checked={location.bookable}
          onChange={(e) => void patch({ bookable: e.target.checked })}
        />
        <span>
          Se reserva este lugar directamente (renta de salón, sala…)
          <span className="block text-xs font-normal text-muted-foreground">
            Los clientes (o el agente de IA) reservan el LUGAR a una hora y por un tiempo, sin que intervenga ninguna persona. Usa el horario de apertura de este lugar y no se empalma con otras reservas.
          </span>
        </span>
      </label>

      {location.bookable && (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium">Duraciones que se pueden reservar</p>
            <div className="flex flex-wrap gap-1.5">
              {DURATION_CHOICES.map((m) => {
                const on = location.rentalMinutes.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={on}
                    className={`rounded-full border px-2.5 py-[3px] text-xs font-medium ${on ? "border-brand bg-brand text-brand-fg" : "border-border-strong bg-background text-text-2 hover:border-text-3"}`}
                    onClick={() => toggleMinutes(m)}
                  >
                    {fmtMin(m)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs font-medium">
              Se puede empezar cada
              <select
                className="block h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={location.rentalStepMinutes}
                onChange={(e) => void patch({ rentalStepMinutes: Number(e.target.value) })}
              >
                {STEP_CHOICES.map((m) => (
                  <option key={m} value={m}>
                    {m === 60 ? "hora en punto (60 min)" : `${fmtMin(m)}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium">
              Tarifa por hora
              <div className="flex gap-1.5">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  className="w-28"
                  defaultValue={location.hourlyPriceCents != null ? location.hourlyPriceCents / 100 : ""}
                  placeholder="Sin tarifa"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    const cents = v === "" ? null : Math.round(Number(v) * 100);
                    if (cents !== null && (!Number.isFinite(cents) || cents < 0)) return;
                    if (cents !== location.hourlyPriceCents) void patch({ hourlyPriceCents: cents });
                  }}
                />
                <select
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  value={location.priceCurrency}
                  onChange={(e) => void patch({ priceCurrency: e.target.value })}
                >
                  {[...new Set(["MXN", "USD", "EUR", "COP", "ARS", "CLP", "PEN", location.priceCurrency])].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            El total de cada reserva es la tarifa por hora × la duración. Para cerrar la salón (mantenimiento, evento privado) crea un bloqueo en Citas.
          </p>
        </div>
      )}
    </div>
  );
}
