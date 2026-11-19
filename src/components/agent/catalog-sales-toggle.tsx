"use client";

import { useEffect, useState } from "react";

/**
 * Interruptor de «cierre de venta»: con él encendido, cuando el cliente paga el link de un artículo del catálogo el
 * sistema registra la venta y descuenta su inventario. Apagado de fábrica.
 */
export function CatalogSalesToggle() {
  const [value, setValue] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/catalog/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { autoRecordSales?: boolean } | null) => {
        if (alive && d) setValue(Boolean(d.autoRecordSales));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (value === null) return null;

  async function change(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      const r = await fetch("/api/catalog/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoRecordSales: next }),
      });
      if (!r.ok) throw new Error();
      setValue(next);
    } catch {
      setError("No se pudo guardar. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="px-4 pt-4 sm:px-6">
      <label className="flex cursor-pointer items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-border-strong"
          checked={value}
          disabled={saving}
          onChange={(e) => void change(e.target.checked)}
        />
        <span>
          <span className="font-medium">Registrar la venta y descontar inventario al confirmarse el pago</span>
          <span className="block text-xs text-muted-foreground">
            Aplica a los links de pago de artículos del catálogo. Un pago de un artículo agotado no se registra: el equipo lo resuelve a mano.
          </span>
        </span>
      </label>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
