"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Aviso de cobro visible en todas las pantallas para quien administra un
 * negocio cliente: pago por vencer (7 días o menos) o ya vencido. Lo decide el
 * servidor (`billingAlert` + `billingDays`); aquí solo se pinta. El de "por
 * vencer" se puede cerrar por esta sesión del navegador; el de "vencido" no.
 */
export function BillingBanner({
  alert,
  days,
}: {
  alert: "soon" | "overdue";
  days: number | null;
}) {
  const key = `billing-banner-closed-${alert}-${days ?? "x"}`;
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    try {
      setClosed(alert === "soon" && sessionStorage.getItem(key) === "1");
    } catch {
      // sin sessionStorage el aviso simplemente se muestra
    }
  }, [alert, key]);

  if (closed) return null;

  const overdue = alert === "overdue";
  const n = days == null ? 0 : Math.abs(days);
  const text = overdue
    ? `Tu pago venció hace ${n} ${n === 1 ? "día" : "días"}. Regulariza tu servicio para que no se pause.`
    : days === 0
      ? "Tu pago vence hoy."
      : `Tu pago vence en ${n} ${n === 1 ? "día" : "días"}.`;

  return (
    <div
      role={overdue ? "alert" : "status"}
      className={cn(
        "flex shrink-0 items-center gap-2 border-b px-3 py-2 text-xs font-medium sm:px-4",
        overdue
          ? "border-danger-soft bg-danger-tint text-danger-text"
          : "border-warning-soft bg-warning-tint text-warning-text"
      )}
    >
      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.8} />
      <span className="min-w-0 flex-1">
        {text}{" "}
        <Link href="/account" className="font-bold underline underline-offset-2">
          Ver estado del servicio
        </Link>
      </span>
      {!overdue && (
        <button
          type="button"
          aria-label="Cerrar el aviso"
          onClick={() => {
            try {
              sessionStorage.setItem(key, "1");
            } catch {
              // ignorar: solo se cierra en esta vista
            }
            setClosed(true);
          }}
          className="rounded p-1 hover:bg-black/5"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      )}
    </div>
  );
}
