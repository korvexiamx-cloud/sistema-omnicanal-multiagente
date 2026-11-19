"use client";

import { TAB_BAR_CLASS, tabClassName } from "@/components/section-tabs-shell";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CHANNEL_LABEL, CHANNEL_ORDER, type Channel } from "@/lib/channels";
import { formatMoneyCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Data = {
  days: 7 | 30;
  conversations: { total: number; unread: number };
  clients: { active: number; deals: number };
  unanswered: number;
  ai: { aiHandled: number; handled: number; pct: number | null };
  pipeline: { openCents: number; openDeals: number; currency: string };
  handoffs: { manual: number; automatic: number };
  sales: { collectedCents: number; payments: number };
  daily: { date: string; count: number }[];
  timezone: string;
  heatmap: {
    total: number;
    cells: number[][];
    peak: { dow: number; hour: number; count: number } | null;
  };
};

type ChannelFilter = Channel | "all";

const DOW_FULL = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const DOW_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
/** Semana de lunes a domingo (índices de `dow`, donde 0 = domingo). */
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];

const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

function dayLabel(date: string, long = false) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-MX", {
    timeZone: "UTC",
    weekday: long ? "long" : "short",
    day: "numeric",
    month: "short",
  });
}

export function DashboardClient() {
  const [channel, setChannel] = useState<ChannelFilter>("all");
  const [days, setDays] = useState<7 | 30>(7);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    fetch(`/api/dashboard?channel=${channel}&days=${days}`, { signal: ctl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setData((await res.json()) as Data);
        setError(false);
      })
      .catch((e) => {
        if ((e as Error).name !== "AbortError") setError(true);
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [channel, days]);

  const filters: { key: ChannelFilter; label: string }[] = [
    { key: "all", label: "Todos" },
    ...CHANNEL_ORDER.map((c) => ({ key: c, label: CHANNEL_LABEL[c] })),
  ];

  return (
    // Mismo marco que las demás ventanas: barra de pestañas arriba (aquí, los canales) y el contenido con su propio scroll.
    <div className="flex h-full flex-col">
      <div role="tablist" aria-label="Canal" className={TAB_BAR_CLASS}>
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={channel === f.key}
            onClick={() => setChannel(f.key)}
            className={tabClassName(channel === f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="space-y-6 p-4 sm:px-6 sm:py-4">
          {!data && loading ? (
            <p className="text-sm text-text-3">Cargando…</p>
          ) : !data ? (
            <p className="text-sm text-destructive">
              {error ? "No se pudo cargar el dashboard." : "Sin datos."}
            </p>
          ) : (
            <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
              <Metrics data={data} />
              <div className="grid gap-4 lg:grid-cols-5">
                <DailyChart data={data} days={days} onDays={setDays} />
                <HumanVsAi data={data} />
              </div>
              <Heatmap data={data} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Metrics({ data }: { data: Data }) {
  const period = data.days === 7 ? "7 días" : "30 días";
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      <Tile
        label="Conversaciones"
        value={String(data.conversations.total)}
        hint={`${data.conversations.unread} sin leer`}
      />
      <Tile
        label="Sin responder"
        value={String(data.unanswered)}
        hint={`de ${data.conversations.total} conversaciones`}
        valueClassName={data.unanswered > 0 ? "text-danger-text" : undefined}
      />
      <Tile
        label="Atendidas por IA"
        value={data.ai.pct === null ? "—" : `${data.ai.pct}%`}
        hint={`${data.ai.aiHandled} de ${data.ai.handled} con IA · ${period}`}
      />
      <Tile
        label="Ventas cobradas"
        value={formatMoneyCents(data.sales.collectedCents, data.pipeline.currency) ?? "—"}
        hint={`${data.sales.payments} ${data.sales.payments === 1 ? "pago" : "pagos"} · 30 días`}
      />
    </div>
  );
}

function DailyChart({
  data,
  days,
  onDays,
}: {
  data: Data;
  days: 7 | 30;
  onDays: (d: 7 | 30) => void;
}) {
  const max = Math.max(1, ...data.daily.map((d) => d.count));
  const total = data.daily.reduce((a, d) => a + d.count, 0);
  const peak = data.daily.reduce((best, d) => (d.count > best.count ? d : best), data.daily[0]!);
  return (
    <Card className="lg:col-span-3">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Conversaciones diarias</CardTitle>
        <div role="tablist" aria-label="Periodo" className="flex gap-1 rounded-full border bg-subtle p-1">
          {([7, 30] as const).map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={days === d}
              onClick={() => onDays(d)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                days === d ? "bg-brand text-brand-fg" : "text-text-2 hover:bg-accent"
              )}
            >
              {d === 7 ? "Semanal" : "Mensual"}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {total === 0 ? (
          <Empty text="Sin conversaciones en este periodo." />
        ) : (
          <>
            <div className="flex h-44 items-end gap-1" role="img" aria-label="Conversaciones por día">
              {data.daily.map((d) => (
                <div
                  key={d.date}
                  title={`${dayLabel(d.date, true)}: ${d.count}`}
                  className="flex h-full min-w-0 flex-1 flex-col justify-end"
                >
                  <div
                    className="w-full rounded-t-sm"
                    style={{
                      height: `${Math.max(d.count > 0 ? 3 : 0, (d.count / max) * 100)}%`,
                      backgroundColor: "var(--chart-1)",
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-1 text-xs text-text-3">
              {data.daily.map((d, i) => (
                <span key={d.date} className="min-w-0 flex-1 truncate text-center">
                  {days === 7 || i % 5 === 0 ? dayLabel(d.date).split(",")[0] : ""}
                </span>
              ))}
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3 border-t pt-3 text-xs">
              <Stat label="Total" value={String(total)} />
              <Stat label="Atención IA" value={data.ai.pct === null ? "—" : `${data.ai.pct}%`} />
              <Stat label="Día pico" value={`${dayLabel(peak.date)} · ${peak.count}`} />
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function HumanVsAi({ data }: { data: Data }) {
  const { aiHandled, handled, pct } = data.ai;
  const human = handled - aiHandled;
  const answered = Math.max(0, data.conversations.total - data.unanswered);
  const R = 52;
  const C = 2 * Math.PI * R;
  const aiLen = handled > 0 ? (aiHandled / handled) * C : 0;
  const legend = [
    { label: "IA", value: aiHandled, color: "var(--chart-1)" },
    { label: "Humano", value: human, color: "var(--chart-2)" },
    { label: "Respondidas", value: answered, color: "var(--chart-3)" },
    { label: "Sin responder", value: data.unanswered, color: "var(--danger)" },
  ];
  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Atención Humano vs IA</CardTitle>
        <Link href="/contabilidad/reportes" className="text-xs font-semibold text-accent-text hover:underline">
          Ver detalle
        </Link>
      </CardHeader>
      <CardContent>
        {handled === 0 ? (
          <Empty text="Aún no hay respuestas en este periodo." />
        ) : (
          <div className="flex flex-wrap items-center gap-5">
            <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0" role="img" aria-label={`${pct}% atendido por IA`}>
              <circle cx="70" cy="70" r={R} fill="none" stroke="var(--chart-2)" strokeWidth="16" />
              <circle
                cx="70"
                cy="70"
                r={R}
                fill="none"
                stroke="var(--chart-1)"
                strokeWidth="16"
                strokeDasharray={`${aiLen} ${C}`}
                transform="rotate(-90 70 70)"
              />
              <text x="70" y="76" textAnchor="middle" className="fill-foreground text-[24px] font-bold">
                {pct}%
              </text>
            </svg>
            <ul className="space-y-2 text-xs">
              {legend.map((l) => (
                <li key={l.label} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: l.color }} aria-hidden />
                  <span className="text-text-2">{l.label}</span>
                  <span className="font-semibold tabular-nums">{l.value}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Heatmap({ data }: { data: Data }) {
  const { cells, total, peak } = data.heatmap;
  const max = Math.max(1, ...cells.flat());
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Mapa de calor de mensajes entrantes</CardTitle>
        <span className="text-xs text-text-3">Últimos 90 días · hora de tu negocio ({data.timezone})</span>
      </CardHeader>
      <CardContent>
        {total === 0 ? (
          <Empty text="Sin mensajes entrantes en los últimos 90 días." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <div className="min-w-[640px]">
                {DOW_ORDER.map((dow) => (
                  <div key={dow} className="mb-0.5 flex items-center gap-0.5">
                    <span className="w-8 shrink-0 text-xs text-text-3">{DOW_SHORT[dow]}</span>
                    {cells[dow]!.map((n, h) => (
                      <div
                        key={h}
                        title={`${DOW_FULL[dow]} ${hourLabel(h)}: ${n} ${n === 1 ? "mensaje" : "mensajes"}`}
                        className="h-6 flex-1 rounded-[3px] bg-muted"
                        style={
                          n > 0
                            ? {
                                backgroundColor: `color-mix(in srgb, var(--chart-1) ${Math.round(12 + (n / max) * 88)}%, transparent)`,
                              }
                            : undefined
                        }
                      />
                    ))}
                  </div>
                ))}
                <div className="flex gap-0.5 pl-8 text-xs text-text-3">
                  {Array.from({ length: 24 }, (_, h) => (
                    <span key={h} className="flex-1 text-center">
                      {h % 3 === 0 ? h : ""}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t pt-3 text-xs">
              <Stat label="Total de entrantes" value={String(total)} />
              <Stat
                label="Horario pico"
                value={peak ? `${DOW_FULL[peak.dow]} ${hourLabel(peak.hour)} · ${peak.count}` : "—"}
              />
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Tile({
  label,
  value,
  hint,
  valueClassName,
}: {
  label: string;
  value: string;
  hint: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-3.5">
      <p className="text-xs font-medium text-text-3">{label}</p>
      <p className={cn("mt-1 text-[22px] font-bold tabular-nums tracking-tight", valueClassName)}>{value}</p>
      <p className="mt-0.5 text-xs text-text-2">{hint}</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-text-3">{label}</dt>
      <dd className="font-semibold capitalize">{value}</dd>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-xs text-text-3">{text}</p>;
}
