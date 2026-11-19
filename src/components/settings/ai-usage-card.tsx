"use client";

import { useEffect, useState } from "react";

type Charge = { billable: boolean; since: string; totalCents: number; currency: string };

const sinceLabel = (iso: string) => new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "long", timeZone: "America/Tijuana" });

/**
 * IA y voz son del operador: aquí el cliente solo ve lo que se suma a su próxima mensualidad. Sin tokens, sin proveedores
 * y sin desglose (`GET /api/settings/ai/usage`).
 */
export function AiUsageCard() {
  const [data, setData] = useState<Charge | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/settings/ai/usage")
      .then((r) => (r.ok ? (r.json() as Promise<Charge>) : null))
      .then((j) => {
        if (alive && j) setData(j);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!data?.billable) return null;
  const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: data.currency }).format(data.totalCents / 100);

  return (
    <div className="rounded-lg border p-4 text-sm">
      <p className="font-semibold">Consumo de IA y voz</p>
      <p className="mt-1 text-2xl font-semibold">{money}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Desde el {sinceLabel(data.since)} · IVA incluido. Se suma a tu próxima mensualidad, no pagas nada aparte.
      </p>
    </div>
  );
}
