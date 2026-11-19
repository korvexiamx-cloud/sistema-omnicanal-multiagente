"use client";

import { useEffect, useState } from "react";
import { CalendarDays, CreditCard, Download, Filter, MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { api } from "@/components/informes/api";
import type { DataReport, ReportType } from "@/server/reports/data";

type Options = { today: string; timezone: string; agenda: boolean; professionals: { id: string; name: string }[] };

const TYPES: { id: ReportType; label: string; hint: string; icon: typeof CalendarDays }[] = [
  { id: "citas", label: "Citas", hint: "Por estado, persona y servicio", icon: CalendarDays },
  { id: "ventas", label: "Ventas y cobros", hint: "Recibos, facturas y pagos en línea", icon: CreditCard },
  { id: "conversaciones", label: "Conversaciones y atención", hint: "Mensajes por canal y quién responde", icon: MessagesSquare },
  { id: "embudo", label: "Clientes y embudo", hint: "Contactos nuevos, etapas y resultados", icon: Filter },
];

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
function prevMonth(iso: string): { from: string; to: string } {
  const first = monthStart(iso);
  const to = addDays(first, -1);
  return { from: monthStart(to), to };
}

/** Reportes de datos: se elige el tipo y el periodo, se ve en pantalla y se descarga en PDF con la marca del negocio. */
export function DataReportsClient() {
  const [options, setOptions] = useState<Options | null>(null);
  const [type, setType] = useState<ReportType>("citas");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [professionalId, setProfessionalId] = useState("");
  const [status, setStatus] = useState("");
  const [report, setReport] = useState<DataReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<Options>("/api/reports/data/options").then((r) => {
      if (!r.ok) return setError(r.message);
      setOptions(r.data);
      setFrom(monthStart(r.data.today));
      setTo(r.data.today);
    });
  }, []);

  const query = () => {
    const p = new URLSearchParams({ type, from, to });
    if (type === "citas" && professionalId) p.set("professionalId", professionalId);
    if (type === "citas" && status) p.set("status", status);
    return p.toString();
  };

  async function generate() {
    setLoading(true);
    setError(null);
    const r = await api<{ report: DataReport }>(`/api/reports/data?${query()}`);
    setLoading(false);
    if (!r.ok) {
      setReport(null);
      return setError(r.message);
    }
    setReport(r.data.report);
  }

  const preset = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
    setReport(null);
  };

  if (!options) return <p className="text-sm text-text-3">{error ?? "Cargando…"}</p>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Reportes en PDF</h1>
        <p className="text-sm text-text-2">Elige el reporte y el periodo; míralo aquí y descárgalo en PDF para presentarlo o archivarlo.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {TYPES.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setType(t.id);
              setReport(null);
            }}
            className={cn(
              "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors",
              type === t.id ? "border-brand bg-brand-veil" : "bg-card hover:border-text-3"
            )}
          >
            <t.icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-text" strokeWidth={1.7} />
            <span>
              <span className="block text-sm font-semibold">{t.label}</span>
              <span className="block text-xs text-text-3">{t.hint}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs font-medium">
            Desde
            <Input type="date" value={from} max={to || undefined} onChange={(e) => (setFrom(e.target.value), setReport(null))} />
          </label>
          <label className="space-y-1 text-xs font-medium">
            Hasta
            <Input type="date" value={to} min={from || undefined} onChange={(e) => (setTo(e.target.value), setReport(null))} />
          </label>
          <div className="flex flex-wrap gap-1.5 pb-0.5">
            <Button size="sm" variant="outline" onClick={() => preset(monthStart(options.today), options.today)}>
              Este mes
            </Button>
            <Button size="sm" variant="outline" onClick={() => { const p = prevMonth(options.today); preset(p.from, p.to); }}>
              Mes pasado
            </Button>
            <Button size="sm" variant="outline" onClick={() => preset(addDays(options.today, -29), options.today)}>
              Últimos 30 días
            </Button>
            <Button size="sm" variant="outline" onClick={() => preset(`${options.today.slice(0, 4)}-01-01`, options.today)}>
              Este año
            </Button>
          </div>
        </div>

        {type === "citas" && (
          <div className="flex flex-wrap gap-3">
            {options.professionals.length > 0 && (
              <label className="space-y-1 text-xs font-medium">
                Persona
                <Select className="w-52" value={professionalId} onChange={(e) => (setProfessionalId(e.target.value), setReport(null))}>
                  <option value="">Todas</option>
                  {options.professionals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <label className="space-y-1 text-xs font-medium">
              Estado
              <Select className="w-44" value={status} onChange={(e) => (setStatus(e.target.value), setReport(null))}>
                <option value="">Todos</option>
                <option value="agendada">Agendadas</option>
                <option value="realizada">Realizadas</option>
                <option value="no_show">No asistió</option>
                <option value="cancelada">Canceladas</option>
              </Select>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={loading || !from || !to} onClick={() => void generate()}>
            {loading ? "Generando…" : "Ver reporte"}
          </Button>
          <a
            href={from && to ? `/api/reports/data/pdf?${query()}` : undefined}
            aria-disabled={!from || !to}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-full border border-border-strong px-4 text-sm font-semibold hover:border-foreground",
              (!from || !to) && "pointer-events-none opacity-50"
            )}
          >
            <Download className="h-4 w-4" /> Descargar PDF
          </a>
          <span className="text-xs text-text-3">Zona horaria: {options.timezone}</span>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>

      {report && (
        <div className="space-y-5">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{report.title}</h2>
            <p className="text-sm text-text-2">{report.subtitle}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {report.summary.map((s) => (
              <div key={s.label} className="rounded-xl border bg-card p-3.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-text-3">{s.label}</p>
                <p className="mt-1 text-xl font-bold tracking-tight">{s.value}</p>
              </div>
            ))}
          </div>

          {report.sections.map((s) => (
            <section key={s.heading} className="space-y-2">
              <h3 className="text-sm font-bold uppercase tracking-wide text-brand-text">{s.heading}</h3>
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wide text-text-3">
                      {s.headers.map((h, i) => (
                        <th key={h} className={cn("px-3 py-2.5", s.align?.[i] === "right" && "text-right")}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.length === 0 ? (
                      <tr>
                        <td colSpan={s.headers.length} className="px-3 py-4 text-center text-text-3">
                          Sin registros en este periodo.
                        </td>
                      </tr>
                    ) : (
                      s.rows.map((r, i) => (
                        <tr key={i} className="border-b last:border-0">
                          {r.map((c, j) => (
                            <td key={j} className={cn("px-3 py-2", s.align?.[j] === "right" && "text-right tabular-nums")}>
                              {c}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {s.note && <p className="text-xs text-text-3">{s.note}</p>}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
