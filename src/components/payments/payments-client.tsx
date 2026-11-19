"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatPhone } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { StageBadge } from "@/components/stage-badge";
import { Button } from "@/components/ui/button";
import { MANUAL_PAYMENT_METHOD_LABEL, summarizePayments } from "@/lib/payments-summary";
import type { ManualPaymentRow } from "@/server/payments/manual";
import { ManualPaymentDialog } from "./manual-payment-dialog";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Payment = {
  id: string;
  leadId: string;
  contactId: string;
  contactName: string;
  contactPhone: string | null;
  stageName: string;
  amountCents: number;
  currency: string;
  status: "created" | "paid" | "cancelled";
  url: string;
  createdAt: string;
  paidAt: string | null;
};

const STATUS_LABEL: Record<Payment["status"], string> = {
  created: "Enviado",
  paid: "Pagado",
  cancelled: "Cancelado",
};

type StatusFilter = "todos" | Payment["status"];

const FILTER_CHIPS: { key: StatusFilter; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "paid", label: "Pagados" },
  { key: "created", label: "Pendientes" },
  { key: "cancelled", label: "Cancelados" },
];

function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(cents / 100);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("es-MX", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PaymentsClient() {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [manuals, setManuals] = useState<ManualPaymentRow[]>([]);
  const [currency, setCurrency] = useState("MXN");
  const [registering, setRegistering] = useState(false);
  const [fStatus, setFStatus] = useState<StatusFilter>("todos");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void refresh();
    // Un pago se confirma por webhook de Stripe, no por acción del operador:
    // no hay evento SSE de lead todavía, así que se refresca por intervalo.
    const id = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(id);
  }, []);

  async function refresh() {
    const res = await fetch("/api/payments").catch(() => null);
    if (!res?.ok) {
      setPayments([]);
      return;
    }
    const data = (await res.json()) as { payments: Payment[]; manualPayments?: ManualPaymentRow[]; currency?: string };
    setPayments(data.payments);
    setManuals(data.manualPayments ?? []);
    if (data.currency) setCurrency(data.currency);
  }

  async function act(p: Payment, kind: "cancel" | "delete") {
    const ok = await confirmDialog(
      kind === "cancel"
        ? `¿Cancelar el cobro de ${formatMoney(p.amountCents, p.currency)} a ${p.contactName}? El link dejará de funcionar y ya no podrá pagarlo.`
        : `¿Eliminar el cobro de ${formatMoney(p.amountCents, p.currency)} a ${p.contactName}? Se borra del registro.`
    );
    if (!ok) return;
    setBusyId(p.id);
    setError(null);
    const res = await fetch(
      kind === "cancel" ? `/api/payments/${p.id}/cancel` : `/api/payments/${p.id}`,
      { method: kind === "cancel" ? "POST" : "DELETE" }
    ).catch(() => null);
    setBusyId(null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(body?.error?.message ?? "No se pudo completar la acción. Intenta de nuevo.");
      return;
    }
    await refresh();
  }

  async function removeManual(m: ManualPaymentRow) {
    if (!await confirmDialog(`¿Eliminar el pago de ${formatMoney(m.amountCents, m.currency)} de ${m.contactName}? Se borra del registro.`)) return;
    setBusyId(m.id);
    setError(null);
    const res = await fetch(`/api/payments/manual/${m.id}`, { method: "DELETE" }).catch(() => null);
    setBusyId(null);
    if (!res?.ok) {
      setError("No se pudo eliminar el pago. Intenta de nuevo.");
      return;
    }
    await refresh();
  }

  const kpi = useMemo(() => summarizePayments(payments ?? [], manuals), [payments, manuals]);

  // Links de Stripe + pagos manuales en una sola lista, lo más reciente primero. Un pago manual ya está pagado.
  type Row = { kind: "link"; at: string; p: Payment } | { kind: "manual"; at: string; m: ManualPaymentRow };
  const rows: Row[] = [
    ...(payments ?? [])
      .filter((p) => fStatus === "todos" || p.status === fStatus)
      .map((p): Row => ({ kind: "link", at: p.createdAt, p })),
    ...(fStatus === "todos" || fStatus === "paid" ? manuals.map((m): Row => ({ kind: "manual", at: m.paidAt, m })) : []),
  ].sort((a, b) => b.at.localeCompare(a.at));

  if (!payments) return <p className="text-sm text-text-3">Cargando…</p>;

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Total de cobros", value: String(kpi.total), tone: "" },
            {
              label: "Pagados",
              value: String(kpi.pagados),
              tone: "border-success-soft text-success-text",
            },
            { label: "Pendientes", value: String(kpi.pendientes), tone: "" },
            {
              label: "Cobrado",
              value: formatMoney(kpi.cobradoCents, kpi.currency),
              tone: "border-success-soft text-success-text",
            },
          ].map((k) => (
            <div
              key={k.label}
              className={cn("rounded-lg border bg-card p-4 text-center", k.tone)}
            >
              <p className="text-xs font-semibold uppercase tracking-wide">
                {k.label}
              </p>
              <p className="mt-1 text-2xl font-bold">{k.value}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setRegistering(true)}>
            Registrar pago manual
          </Button>
          <span className="ml-2 text-sm text-muted-foreground">Estado:</span>
          {FILTER_CHIPS.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFStatus(c.key)}
              className={cn(
                "rounded-md border px-3 py-1 text-sm",
                fStatus === c.key ? "bg-accent font-semibold" : "hover:bg-accent"
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {kpi.otherCurrency > 0 && (
          <p className="text-xs text-text-3">
            {kpi.otherCurrency} pago{kpi.otherCurrency === 1 ? "" : "s"} en otra moneda no suma{kpi.otherCurrency === 1 ? "" : "n"} en «Cobrado».
          </p>
        )}
        {rows.length === 0 && (
          <p className="text-sm text-text-3">
            {payments.length + manuals.length === 0
              ? "Todavía no hay cobros: manda un link de cobro o registra un pago manual."
              : "No hay pagos en este estado."}
          </p>
        )}
        <ul className="divide-y rounded-md border">
          {rows.map((row) =>
            row.kind === "manual" ? (
              <li key={row.m.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/comunicacion/bandeja?contact=${row.m.contactId}`}
                      className="text-sm font-medium hover:underline"
                    >
                      {row.m.contactName}
                    </Link>
                    <Badge variant="default">Pagado</Badge>
                    <Badge variant="secondary">{MANUAL_PAYMENT_METHOD_LABEL[row.m.method]}</Badge>
                  </div>
                  {(row.m.concept || row.m.note) && (
                    <p className="text-xs text-text-2">
                      {row.m.concept}
                      {row.m.concept && row.m.note ? " · " : ""}
                      {row.m.note}
                    </p>
                  )}
                  <p className="text-xs text-text-3">Pagado {formatDate(row.m.paidAt)} · registrado a mano</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold">{formatMoney(row.m.amountCents, row.m.currency)}</span>
                  <button
                    type="button"
                    disabled={busyId === row.m.id}
                    onClick={() => void removeManual(row.m)}
                    className="text-sm text-destructive hover:underline disabled:opacity-50"
                  >
                    Eliminar
                  </button>
                </div>
              </li>
            ) : (
            (() => {
              const p = row.p;
              return (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 p-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/comunicacion/bandeja?contact=${p.contactId}`}
                    className="text-sm font-medium hover:underline"
                  >
                    {p.contactName}
                  </Link>
                  <Badge variant={p.status === "paid" ? "default" : "secondary"}>
                    {STATUS_LABEL[p.status]}
                  </Badge>
                </div>
                <p className="text-xs text-text-2">
                  {p.contactPhone ? `${formatPhone(p.contactPhone)} · ` : ""}
                  Etapa:{" "}
                  <Link href="/comercial/pipeline" className="hover:opacity-80">
                    <StageBadge name={p.stageName} />
                  </Link>
                </p>
                <p className="text-xs text-text-3">
                  Enviado {formatDate(p.createdAt)}
                  {p.paidAt ? ` · Pagado ${formatDate(p.paidAt)}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold">
                  {formatMoney(p.amountCents, p.currency)}
                </span>
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-sm text-brand-text hover:underline"
                >
                  Ver link
                </a>
                {p.status === "created" && (
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void act(p, "cancel")}
                    className="text-sm text-text-2 hover:underline disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                )}
                {p.status === "cancelled" && (
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void act(p, "delete")}
                    className="text-sm text-destructive hover:underline disabled:opacity-50"
                  >
                    Eliminar
                  </button>
                )}
              </div>
            </li>
              );
            })()
            )
          )}
        </ul>
      </section>

      {registering && (
        <ManualPaymentDialog
          currency={currency}
          onClose={() => setRegistering(false)}
          onSaved={() => {
            setRegistering(false);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
