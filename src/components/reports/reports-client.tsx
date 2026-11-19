"use client";

import { useCallback, useEffect, useState } from "react";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { formatMoneyCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type StageRow = {
  stageId: string;
  name: string;
  kind: "open" | "won" | "lost";
  position: number;
  count: number;
};

type ChannelRow = {
  channel: Channel;
  created: number;
  won: number;
  lost: number;
  revenueCents: number;
  currency: string | null;
};

type AgentRow = { source: "dueno" | "bot" | "sistema" | "migracion"; won: number };

type MessageOriginRow = {
  origin: "ai" | "operator" | "manual" | "template";
  count: number;
};

type PaymentMetrics = {
  linksCreated: number;
  linksPaid: number;
  collectedCents: number;
  currency: string | null;
  paymentRate: number | null;
};

type ReportData = {
  preset: "7d" | "30d" | "90d";
  totals: {
    created: number;
    won: number;
    lost: number;
    conversionRate: number | null;
    revenueCents: number;
    currency: string | null;
  };
  funnel: StageRow[];
  byChannel: ChannelRow[];
  byAgent: AgentRow[];
  messagesByOrigin: MessageOriginRow[];
  payments: PaymentMetrics | null;
};

const RANGE_LABEL: Record<ReportData["preset"], string> = {
  "7d": "Últimos 7 días",
  "30d": "Últimos 30 días",
  "90d": "Últimos 90 días",
};

/** Slot categórico fijo por canal — mismo orden en toda la pantalla. */
const CHANNEL_COLOR: Record<Channel, string> = {
  whatsapp: "var(--chart-1)",
  instagram: "var(--chart-2)",
  messenger: "var(--chart-3)",
  telegram: "var(--chart-4)",
  email: "var(--chart-5)",
  webchat: "var(--chart-6, var(--chart-3))",
};

const STAGE_KIND_COLOR: Record<StageRow["kind"], string> = {
  open: "var(--chart-1)",
  won: "var(--success)",
  lost: "var(--danger)",
};

/** Escapa una celda para CSV (RFC 4180): comillas dobladas, envuelve si hace falta. */
function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: (string | number)[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function buildReportCsv(data: ReportData): string {
  const currency = data.totals.currency ?? "MXN";
  const rows: (string | number)[][] = [
    ["Reporte", RANGE_LABEL[data.preset]],
    [],
    ["Totales"],
    ["Prospectos nuevos", data.totals.created],
    ["Ganados", data.totals.won],
    ["Perdidos", data.totals.lost],
    [
      "Tasa de conversión",
      data.totals.conversionRate === null
        ? "—"
        : `${Math.round(data.totals.conversionRate * 100)}%`,
    ],
    ["Ingresos ganados", formatMoneyCents(data.totals.revenueCents, currency) ?? "—"],
    [],
    ["Embudo del pipeline"],
    ["Etapa", "Prospectos"],
    ...data.funnel.map((s) => [s.name, s.count]),
    [],
    ["Por canal"],
    ["Canal", "Nuevos", "Ganados", "Perdidos", "Ingresos"],
    ...data.byChannel.map((c) => [
      CHANNEL_LABEL[c.channel],
      c.created,
      c.won,
      c.lost,
      formatMoneyCents(c.revenueCents, c.currency ?? currency) ?? "—",
    ]),
    [],
    ["Quién cierra"],
    ["Agente", "Ganados"],
    ...data.byAgent.map((a) => [a.source, a.won]),
    [],
    ["Mensajes por origen"],
    ["Origen", "Cantidad"],
    ...data.messagesByOrigin.map((m) => [m.origin, m.count]),
  ];
  if (data.payments) {
    rows.push(
      [],
      ["Ventas (links de cobro)"],
      ["Links generados", data.payments.linksCreated],
      ["Links pagados", data.payments.linksPaid],
      [
        "Tasa de cobro",
        data.payments.paymentRate === null
          ? "—"
          : `${Math.round(data.payments.paymentRate * 100)}%`,
      ],
      [
        "Monto cobrado",
        formatMoneyCents(data.payments.collectedCents, data.payments.currency ?? currency) ?? "—",
      ]
    );
  }
  return toCsv(rows);
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ReportsClient() {
  const [range, setRange] = useState<ReportData["preset"]>("30d");
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (preset: ReportData["preset"]) => {
    setLoading(true);
    const res = await fetch(`/api/reports?range=${preset}`).catch(() => null);
    setLoading(false);
    if (!res?.ok) return;
    setData((await res.json()) as ReportData);
  }, []);

  useEffect(() => {
    void load(range);
  }, [range, load]);

  const currency = data?.totals.currency ?? "MXN";
  const maxFunnel = Math.max(1, ...(data?.funnel.map((s) => s.count) ?? [1]));
  const maxChannelCreated = Math.max(1, ...(data?.byChannel.map((c) => c.created) ?? [1]));

  const wonByBot = data?.byAgent.find((a) => a.source === "bot")?.won ?? 0;
  const wonByHuman = data?.byAgent
    .filter((a) => a.source !== "bot")
    .reduce((acc, a) => acc + a.won, 0) ?? 0;
  const wonTotal = wonByBot + wonByHuman;

  const ORIGIN_LABEL: Record<MessageOriginRow["origin"], string> = {
    ai: "IA",
    operator: "Operador",
    manual: "Manual (celular)",
    template: "Plantilla",
  };
  const totalMessages = data?.messagesByOrigin.reduce((a, r) => a + r.count, 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[17px] font-bold tracking-tight">Reportes</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Rango de fechas"
            className="flex gap-1 rounded-full border bg-subtle p-1"
          >
            {(["7d", "30d", "90d"] as const).map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={range === p}
                onClick={() => setRange(p)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                  range === p
                    ? "bg-brand text-brand-fg"
                    : "text-text-2 hover:bg-accent hover:text-foreground"
                )}
              >
                {RANGE_LABEL[p]}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!data}
            onClick={() => {
              if (!data) return;
              const stamp = new Date().toISOString().slice(0, 10);
              downloadCsv(`reporte-${data.preset}-${stamp}.csv`, buildReportCsv(data));
            }}
            className="rounded-full border bg-subtle px-3 py-1.5 text-xs font-semibold text-text-2 transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            Exportar CSV
          </button>
        </div>
      </div>

      {loading && !data ? (
        <p className="text-sm text-text-3">Cargando…</p>
      ) : !data ? (
        <p className="text-sm text-destructive">No se pudieron cargar los reportes.</p>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <StatTile label="Prospectos nuevos" value={String(data.totals.created)} />
            <StatTile
              label="Ganados"
              value={String(data.totals.won)}
              valueClassName="text-success-text"
            />
            <StatTile
              label="Perdidos"
              value={String(data.totals.lost)}
              valueClassName="text-danger-text"
            />
            <StatTile
              label="Tasa de conversión"
              value={
                data.totals.conversionRate === null
                  ? "—"
                  : `${Math.round(data.totals.conversionRate * 100)}%`
              }
            />
            <StatTile
              label="Ingresos ganados"
              value={formatMoneyCents(data.totals.revenueCents, currency) ?? "—"}
            />
          </div>

          {/* Embudo por etapa (distribución ACTUAL del pipeline) */}
          <Card>
            <CardHeader>
              <CardTitle>Embudo del pipeline</CardTitle>
            </CardHeader>
            <CardContent>
              {data.funnel.length === 0 ? (
                <EmptyState text="Todavía no hay etapas configuradas." />
              ) : (
                <ul className="space-y-2.5">
                  {data.funnel.map((stage) => (
                    <li key={stage.stageId} className="flex items-center gap-3">
                      <span className="w-32 shrink-0 truncate text-xs font-medium">
                        {stage.name}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${(stage.count / maxFunnel) * 100}%`,
                            backgroundColor: STAGE_KIND_COLOR[stage.kind],
                          }}
                        />
                      </div>
                      <span className="w-8 shrink-0 text-right text-xs tabular-nums text-text-2">
                        {stage.count}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Por canal */}
            <Card>
              <CardHeader>
                <CardTitle>Por canal</CardTitle>
              </CardHeader>
              <CardContent>
                {data.byChannel.length === 0 ? (
                  <EmptyState text="Sin movimientos en este rango." />
                ) : (
                  <div className="space-y-4">
                    {data.byChannel.map((row) => (
                      <div key={row.channel} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-semibold">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: CHANNEL_COLOR[row.channel] }}
                              aria-hidden
                            />
                            {CHANNEL_LABEL[row.channel]}
                          </span>
                          <span className="text-text-2">
                            {row.created} nuevos · {row.won} ganados · {row.lost} perdidos
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${(row.created / maxChannelCreated) * 100}%`,
                              backgroundColor: CHANNEL_COLOR[row.channel],
                            }}
                          />
                        </div>
                        {row.revenueCents > 0 && (
                          <p className="text-xs text-text-3">
                            {formatMoneyCents(row.revenueCents, row.currency ?? currency)} en
                            tratos ganados
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Por agente: IA vs Humano */}
            <Card>
              <CardHeader>
                <CardTitle>Quién cierra: IA vs. humano</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {wonTotal === 0 ? (
                  <EmptyState text="Sin tratos ganados en este rango." />
                ) : (
                  <div className="space-y-2">
                    <div className="flex h-3 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full"
                        style={{
                          width: `${(wonByBot / wonTotal) * 100}%`,
                          backgroundColor: "var(--accent)",
                        }}
                        aria-hidden
                      />
                      <div className="h-full w-0.5 shrink-0 bg-[var(--bg)]" aria-hidden />
                      <div
                        className="h-full flex-1"
                        style={{ backgroundColor: "var(--text-4)" }}
                        aria-hidden
                      />
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: "var(--accent)" }}
                          aria-hidden
                        />
                        Agente de IA — {wonByBot} ({Math.round((wonByBot / wonTotal) * 100)}%)
                      </span>
                      <span className="flex items-center gap-1.5 font-semibold text-text-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: "var(--text-4)" }}
                          aria-hidden
                        />
                        Humano — {wonByHuman} ({Math.round((wonByHuman / wonTotal) * 100)}%)
                      </span>
                    </div>
                  </div>
                )}

                <div className="border-t pt-4">
                  <p className="mb-2 text-xs font-semibold text-text-2">
                    Volumen de respuestas enviadas
                  </p>
                  {totalMessages === 0 ? (
                    <EmptyState text="Sin mensajes salientes en este rango." />
                  ) : (
                    <ul className="space-y-1.5">
                      {data.messagesByOrigin.map((row) => (
                        <li
                          key={row.origin}
                          className="flex items-center justify-between text-xs"
                        >
                          <span className="text-text-2">{ORIGIN_LABEL[row.origin]}</span>
                          <span className="font-semibold tabular-nums">
                            {row.count}{" "}
                            <span className="font-normal text-text-3">
                              ({Math.round((row.count / totalMessages) * 100)}%)
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Ventas: cobros reales vía links de pago (Stripe), no solo tratos "ganados" */}
          {data.payments && (
            <Card>
              <CardHeader>
                <CardTitle>Ventas</CardTitle>
              </CardHeader>
              <CardContent>
                {data.payments.linksCreated === 0 && data.payments.linksPaid === 0 ? (
                  <EmptyState text="Sin links de cobro en este rango." />
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <MiniStat label="Links generados" value={String(data.payments.linksCreated)} />
                    <MiniStat
                      label="Links pagados"
                      value={String(data.payments.linksPaid)}
                      valueClassName="text-success-text"
                    />
                    <MiniStat
                      label="Tasa de cobro"
                      value={
                        data.payments.paymentRate === null
                          ? "—"
                          : `${Math.round(data.payments.paymentRate * 100)}%`
                      }
                    />
                    <MiniStat
                      label="Monto cobrado"
                      value={
                        formatMoneyCents(
                          data.payments.collectedCents,
                          data.payments.currency ?? currency
                        ) ?? "—"
                      }
                      valueClassName="text-success-text"
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function MiniStat({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-lg border bg-subtle p-3">
      <p className="text-xs font-medium text-text-3">{label}</p>
      <p className={cn("mt-1 text-[18px] font-bold tabular-nums tracking-tight", valueClassName)}>
        {value}
      </p>
    </div>
  );
}

function StatTile({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-3.5">
      <p className="text-xs font-medium text-text-3">{label}</p>
      <p className={cn("mt-1 text-[22px] font-bold tabular-nums tracking-tight", valueClassName)}>
        {value}
      </p>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="text-xs text-text-3">{text}</p>;
}
