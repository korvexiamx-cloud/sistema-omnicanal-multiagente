"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { fmtMxn, fmtUsd } from "@/lib/fx";

type Usage = {
  used: number;
  limit: number;
  remaining: number;
  periodStart: string;
  resetsAt: string;
  overage: number;
  /** Mensajes dentro de la ventana gratis de 72 h de un anuncio (no gastan la bolsa). */
  freeByAds?: number;
  pricePerMessageUsd: number | null;
  estimatedCostUsd: number | null;
  projectedUsed: number;
  projectedCostUsd: number | null;
  usdMxnRate: number;
};


const nf = new Intl.NumberFormat("es-MX");

/**
 * Ajustes → WhatsApp, dentro de la franja "Número conectado": cuántas de las 1,000 respuestas gratis del mes se han
 * usado. Aproximado — Meta cuenta de verdad (Insights del número).
 */
export function WhatsappUsageCard() {
  const [data, setData] = useState<Usage | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/settings/whatsapp/usage")
      .then((r) => (r.ok ? (r.json() as Promise<Usage>) : null))
      .then((j) => {
        if (alive && j) setData(j);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!data) return null;

  const pct = Math.min(100, Math.round((data.used / data.limit) * 100));
  const over = data.used >= data.limit;
  const near = !over && pct >= 80;
  const resets = new Date(data.resetsAt).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

  return (
    <div className="w-full space-y-1.5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">
          Respuestas gratis del mes: {nf.format(data.used)} de {nf.format(data.limit)} usadas
        </span>
        <span className="text-xs opacity-80">
          {over ? "Bolsa agotada" : `${nf.format(data.remaining)} restantes`} · se reinicia el {resets}
        </span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-black/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={data.limit}
        aria-valuenow={Math.min(data.used, data.limit)}
        aria-label="Respuestas gratis usadas este mes"
      >
        <div
          className={cn(
            "h-full rounded-full transition-all",
            over ? "bg-destructive" : near ? "bg-amber-500" : "bg-primary"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      {(data.freeByAds ?? 0) > 0 && (
        <p className="text-xs opacity-80">
          {nf.format(data.freeByAds ?? 0)} mensajes de este mes fueron gratis por venir de un anuncio (ventana de 72 h) y no gastaron la bolsa.
        </p>
      )}
      <p className="text-xs opacity-80">
        {data.overage > 0 ? (
          <>
            Excedente: <b>{nf.format(data.overage)}</b> respuestas
            {data.estimatedCostUsd !== null
              ? ` ≈ ${fmtUsd(data.estimatedCostUsd)} (${fmtMxn(data.estimatedCostUsd, data.usdMxnRate)}) a ${fmtUsd(data.pricePerMessageUsd ?? 0)} c/u.`
              : ". Configura WA_SERVICE_MESSAGE_PRICE_USD para estimar el costo."}{" "}
          </>
        ) : null}
        Al ritmo actual cerrarías el mes en ~{nf.format(data.projectedUsed)}
        {data.projectedCostUsd !== null && data.projectedCostUsd > 0
          ? ` (≈ ${fmtUsd(data.projectedCostUsd)} / ${fmtMxn(data.projectedCostUsd, data.usdMxnRate)} a Meta)`
          : ""}
        .
      </p>
      <p className={cn("text-xs", over ? "text-destructive" : "opacity-80")}>
        {over
          ? "Desde aquí Meta cobra cada respuesta: verifica que tu tarjeta de Meta esté vigente para que tus mensajes no dejen de salir. "
          : near
            ? "Te acercas al límite: revisa que tu tarjeta de Meta esté vigente. "
            : ""}
        Cifra aproximada del CRM; la oficial está en Insights de Meta (no descuenta mensajes gratis por anuncios).
      </p>
    </div>
  );
}
