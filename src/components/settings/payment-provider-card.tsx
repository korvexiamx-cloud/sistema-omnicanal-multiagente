"use client";

import { useEffect, useState } from "react";
import { CollapsibleCard } from "@/components/ui/collapsible-card";

type Payload = {
  providers: { id: string; label: string; connected: boolean }[];
  preferred: string | null;
};

/**
 * Con qué se cobra por defecto cuando el negocio conectó más de un proveedor (Stripe, Mercado Pago, PayPal). Con uno
 * solo no hay nada que elegir y la tarjeta no aparece.
 */
export function PaymentProviderCard({ reloadKey }: { reloadKey?: number }) {
  const [data, setData] = useState<Payload | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void fetch("/api/settings/payments/provider")
      .then((r) => (r.ok ? (r.json() as Promise<Payload>) : null))
      .then(setData)
      .catch(() => setData(null));
  }, [reloadKey]);

  const connected = data?.providers.filter((p) => p.connected) ?? [];
  if (!data || connected.length < 2) return null;

  async function choose(provider: string) {
    setSaved(false);
    const res = await fetch("/api/settings/payments/provider", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: provider || null }),
    }).catch(() => null);
    if (res?.ok) {
      setData((d) => (d ? { ...d, preferred: provider || null } : d));
      setSaved(true);
    }
  }

  return (
    <CollapsibleCard
      title="Cobrar con…"
      defaultOpen
    >
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={data.preferred ?? ""}
          onChange={(e) => void choose(e.target.value)}
          className="h-9 rounded-md border border-border-strong bg-background px-3 text-sm"
          aria-label="Proveedor de cobro predeterminado"
        >
          <option value="">El primero conectado</option>
          {connected.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        {saved && <span className="text-xs text-text-3">Guardado ✓</span>}
      </div>
    </CollapsibleCard>
  );
}
