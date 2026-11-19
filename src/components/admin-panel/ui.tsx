import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { STATE_LABEL, type ClientState } from "@/lib/client-state";

/** Piezas de presentación (sin estado) del panel de administración. */

export const money = (cents: number, cur = "MXN"): string => new Intl.NumberFormat("es-MX", { style: "currency", currency: cur }).format(cents / 100);
export const usd = (n: number): string => `${n.toLocaleString("en-US", { style: "currency", currency: "USD" })} USD`;

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
}

export function PageBody({ children }: { children: ReactNode }) {
  return <div className="space-y-5 p-4 sm:px-6 sm:py-5">{children}</div>;
}

export function Card2({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3 rounded-lg border border-border-strong bg-card p-5 shadow-sm", className)}>
      {title && <h2 className="text-sm font-semibold uppercase tracking-tight">{title}</h2>}
      {children}
    </section>
  );
}

/** Sección contraíble sin JavaScript (`<details>`): título, nota corta a la derecha y contenido. */
export function Panel({ title, meta, open, children }: { title: ReactNode; meta?: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group rounded-lg border border-border-strong bg-card shadow-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5">
        <span className="font-semibold uppercase leading-snug tracking-tight">{title}</span>
        <span className="flex items-center gap-2 text-sm text-text-2">
          {meta}
          <span aria-hidden className="transition-transform group-open:rotate-180">▾</span>
        </span>
      </summary>
      <div className="space-y-4 border-t p-5">{children}</div>
    </details>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "bad" | "warn" }) {
  return (
    <div className="rounded-lg border border-border-strong bg-card p-4 shadow-sm">
      <div className="text-xs font-semibold uppercase text-text-2">{label}</div>
      <div className={cn("mt-1 text-xl font-semibold", tone === "bad" && "text-danger-text", tone === "warn" && "text-warning-text")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-text-2">{sub}</div>}
    </div>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed p-6 text-center text-sm text-text-2">{children}</p>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p role="alert" className="text-sm font-medium text-danger-text">{children}</p>;
}

const STATE_VARIANT: Record<ClientState, "success" | "warning" | "destructive" | "secondary"> = {
  active: "success",
  soon: "warning",
  overdue: "destructive",
  suspended: "destructive",
  noplan: "secondary",
};

export function StateBadge({ state }: { state: ClientState }) {
  return <Badge variant={STATE_VARIANT[state]}>{STATE_LABEL[state]}</Badge>;
}

export const tableWrap = "overflow-x-auto rounded-md border";
export const th = "px-3 py-2 text-left text-xs font-semibold uppercase text-text-2";
export const td = "px-3 py-2 align-middle text-sm";
