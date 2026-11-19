"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { partyAmount, partyMinutes } from "@/lib/agenda-party";

export type PartyValue = { extraMinutesPerPerson: number; pricePerPerson: boolean };

export const NO_PARTY_EFFECT: PartyValue = { extraMinutesPerPerson: 0, pricePerPerson: false };

function fmtMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/**
 * «Si van varias personas»: lo que cambia en una cita de un artículo que se agenda con cita. Vive en el Catálogo
 * junto a la duración y el precio: el tiempo y el cobro de cada cita se definen aquí y se multiplican por las
 * personas que van (1 persona = lo normal; 2 = el doble si así se configura; un grupo = tantas como lleguen).
 */
export function PartyFields({
  value,
  onChange,
  durationMinutes,
  priceCents,
  currency,
  disabled,
}: {
  value: PartyValue;
  onChange: (next: PartyValue) => void;
  /** Para el ejemplo; sin duración no se muestra. */
  durationMinutes: number | null;
  priceCents: number | null;
  currency?: string | null;
  disabled?: boolean;
}) {
  const people = 3;
  const fmtMoney = (c: number) =>
    (c / 100).toLocaleString("es-MX", { style: "currency", currency: currency || "MXN" });
  const doubles = durationMinutes != null && value.extraMinutesPerPerson === durationMinutes;
  const example: string[] = [];
  if (durationMinutes != null) {
    example.push(`dura ${fmtMinutes(partyMinutes(durationMinutes, value.extraMinutesPerPerson, people))}`);
  }
  if (priceCents != null) {
    example.push(`cuesta ${fmtMoney(partyAmount(priceCents, value.pricePerPerson, people))}`);
  }

  return (
    <div className="mt-2 space-y-1.5 rounded-md border bg-muted/30 p-2">
      <p className="text-xs font-medium text-muted-foreground">Si van varias personas a la misma cita</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <div className="flex items-center gap-1.5">
          <Label className="text-xs font-normal">Cada persona extra suma</Label>
          <Input
            type="number"
            min={0}
            max={600}
            disabled={disabled}
            defaultValue={value.extraMinutesPerPerson}
            key={value.extraMinutesPerPerson}
            aria-label="Minutos extra por cada persona"
            className="h-7 w-16 text-xs"
            onBlur={(e) => {
              const v = Math.min(600, Math.max(0, Math.round(Number(e.target.value)) || 0));
              if (v !== value.extraMinutesPerPerson) onChange({ ...value, extraMinutesPerPerson: v });
            }}
          />
          <span className="text-xs text-muted-foreground">min</span>
          {durationMinutes != null && !doubles && (
            <button
              type="button"
              disabled={disabled}
              className="text-xs text-brand-text hover:underline disabled:opacity-50"
              onClick={() => onChange({ ...value, extraMinutesPerPerson: Math.min(600, durationMinutes) })}
            >
              Igual a la duración (2 personas = el doble)
            </button>
          )}
        </div>
        <label className="flex items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            className="h-4 w-4"
            disabled={disabled}
            checked={value.pricePerPerson}
            onChange={(e) => onChange({ ...value, pricePerPerson: e.target.checked })}
          />
          Cobrar por persona (el precio se multiplica)
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {value.extraMinutesPerPerson === 0 && !value.pricePerPerson
          ? "Así, una cita con varias personas dura y cuesta lo mismo que con una."
          : example.length > 0
            ? `Con ${people} personas: ${example.join(" y ")}.`
            : "El tiempo y el cobro se multiplican por las personas que van."}
      </p>
    </div>
  );
}

/** Para un artículo ya guardado: lee y guarda al instante en el servicio de agenda ligado. */
export function CatalogPartyEditor({
  itemId,
  durationMinutes,
  priceCents,
  currency,
}: {
  itemId: string;
  durationMinutes: number | null;
  priceCents: number | null;
  currency?: string | null;
}) {
  const [party, setParty] = useState<PartyValue | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/catalog/${itemId}/party`)
      .then((r) => (r.ok ? (r.json() as Promise<{ party: PartyValue | null }>) : null))
      .then((d) => {
        if (alive) setParty(d?.party ?? NO_PARTY_EFFECT);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [itemId]);

  if (!party) return null;

  async function save(next: PartyValue) {
    const prev = party;
    setParty(next);
    setError(null);
    const res = await fetch(`/api/catalog/${itemId}/party`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => null);
    if (!res?.ok) {
      setParty(prev);
      setError("No se pudo guardar; inténtalo de nuevo.");
      return;
    }
    setParty(((await res.json()) as { party: PartyValue }).party);
  }

  return (
    <>
      <PartyFields
        value={party}
        onChange={(n) => void save(n)}
        durationMinutes={durationMinutes}
        priceCents={priceCents}
        currency={currency}
      />
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </>
  );
}
