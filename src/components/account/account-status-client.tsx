"use client";
import { OperatorText } from "@/components/operator-provider";

import { AiUsageCard } from "@/components/settings/ai-usage-card";
import { LegalCard } from "@/components/account/legal-card";
import { WhatsappUsageCard } from "@/components/settings/whatsapp-usage-card";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cycleSuffix, type BillingCycle } from "@/lib/billing-cycle";
import { cn } from "@/lib/utils";

type Status = {
  planId: string | null;
  organizationName: string;
  serviceStatus: "active" | "suspended";
  suspendedReason: string | null;
  planName: string | null;
  planAmountCents: number | null;
  planCurrency: string | null;
  billingCycle: BillingCycle | null;
  nextPaymentDueAt: string | null;
  lastPaymentAt: string | null;
  daysLeft: number | null;
  users: { current: number; max: number | null };
  locations: { current: number; max: number | null };
  agents?: { current: number; max: number };
  payments: { folio: number; amountCents: number; currency: string; method: string | null; paidAt: string }[];
  aiKeyMode: "own" | "operator";
  /** Cuenta en prueba de autoservicio: sin plan ni monto todavía. */
  isTrial?: boolean;
};

type PayablePlan = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  /** Fracción de IVA y total con IVA, si el panel los manda (precio sin IVA = `priceCents`). */
  ivaRate?: number;
  totalCents?: number;
  currency: string;
  billingCycle: BillingCycle | null;
  durationDays: number | null;
  maxUsers: number | null;
  maxLocations: number | null;
  /** Agentes de IA del plan (si el panel lo manda); NULL/ausente = el del negocio. */
  maxAgents?: number | null;
  autoRenew: boolean;
};

const SOON_DAYS = 3;

function money(cents: number | null, currency: string | null): string {
  if (cents === null) return "Sin definir";
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: currency ?? "MXN" }).format(cents / 100);
}

function date(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-MX", { year: "numeric", month: "long", day: "numeric" });
}

function banner(s: Status): { tone: string; title: string; text: string } {
  if (s.serviceStatus === "suspended") {
    return {
      tone: "border-danger-soft bg-danger-tint text-danger-text",
      title: "Servicio suspendido",
      text: s.suspendedReason ?? "Comunícate con tu proveedor para reactivarlo.",
    };
  }
  if (s.isTrial && s.daysLeft !== null) {
    if (s.daysLeft <= 0) {
      return {
        tone: "border-danger-soft bg-danger-tint text-danger-text",
        title: "Tu prueba terminó",
        text: "Elige un plan abajo para seguir usando el sistema. Tu información y tus conversaciones se conservan; el agente está en pausa hasta que pagues.",
      };
    }
    return {
      tone: "border-brand/30 bg-brand-soft text-foreground",
      title: "Estás en tu prueba gratis",
      text: `Te ${s.daysLeft === 1 ? "queda 1 día" : `quedan ${s.daysLeft} días`}. Elige un plan antes de que termine para no interrumpir tu servicio.`,
    };
  }
  if (s.daysLeft === null) {
    return {
      tone: "border-border bg-muted/40 text-foreground",
      title: "Sin fecha de pago",
      text: "Tu proveedor aún no ha definido tu próximo pago.",
    };
  }
  if (s.daysLeft < 0) {
    const n = Math.abs(s.daysLeft);
    return {
      tone: "border-danger-soft bg-danger-tint text-danger-text",
      title: "Pago vencido",
      text: `Tu pago venció hace ${n} día${n === 1 ? "" : "s"}. Realízalo cuanto antes para evitar que se suspenda el servicio.`,
    };
  }
  if (s.daysLeft <= SOON_DAYS) {
    return {
      tone: "border-warning-soft bg-warning-tint text-warning-text",
      title: "Próximo a vencer",
      text: s.daysLeft === 0 ? "Tu pago vence hoy." : `Tu pago vence en ${s.daysLeft} día${s.daysLeft === 1 ? "" : "s"}.`,
    };
  }
  return {
    tone: "border-success-soft bg-success-tint text-success-text",
    title: "Al día",
    text: `Tu servicio está al corriente. Próximo pago en ${s.daysLeft} días.`,
  };
}

function Usage({ label, current, max }: { label: string; current: number; max: number | null }) {
  const pct = max ? Math.min(100, Math.round((current / max) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span>{label}</span>
        <span className="font-semibold">
          {current} de {max ?? "sin límite"}
        </span>
      </div>
      {max !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn("h-full rounded-full", pct >= 100 ? "bg-danger-text" : "bg-brand")}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

function PlanOptions({
  plans,
  current,
  paid,
  agentsMax,
}: {
  plans: PayablePlan[];
  current: string | null;
  paid: "ok" | "cancelado" | null;
  /** Tope de agentes de IA de este negocio (lo que el operador le asignó). */
  agentsMax: number | null;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pay(planId: string) {
    setBusy(planId);
    setError(null);
    const res = await fetch("/api/account/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
    if (!res?.ok || !body?.url) {
      setError(body?.error?.message ?? "No se pudo generar el link de pago. Intenta de nuevo.");
      setBusy(null);
      return;
    }
    window.location.assign(body.url);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Planes disponibles</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {paid === "ok" && (
          <p className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">
            ¡Gracias! Estamos confirmando tu pago; tu plan se actualiza en unos segundos.
          </p>
        )}
        {paid === "cancelado" && <p className="text-sm text-muted-foreground">El pago se canceló. No se hizo ningún cargo.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {plans.map((p) => {
            const isCurrent = p.id === current;
            return (
              <div key={p.id} className={cn("flex flex-col rounded-lg border p-4", isCurrent && "border-brand")}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-bold">{p.name}</span>
                  {isCurrent && <span className="text-xs font-semibold text-brand uppercase">Tu plan actual</span>}
                </div>
                <p className="mt-1 text-2xl font-bold tracking-tight">
                  {money(p.priceCents, p.currency)}
                  <span className="text-sm font-medium text-muted-foreground">{cycleSuffix(p.billingCycle, p.durationDays)}</span>
                </p>
                {p.totalCents != null && p.ivaRate != null && (
                  <p className="text-xs text-muted-foreground">
                    + IVA {Math.round(p.ivaRate * 100)}% = {money(p.totalCents, p.currency)} en total
                  </p>
                )}
                {p.description && <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>}
                <ul className="mt-2 space-y-0.5 text-sm">
                  <li>{p.maxUsers ? `${p.maxUsers} cuenta${p.maxUsers === 1 ? "" : "s"} de equipo` : "Cuentas de equipo sin límite"}</li>
                  <li>{p.maxLocations ? `${p.maxLocations} sucursal${p.maxLocations === 1 ? "" : "es"}` : "Sucursales sin límite"}</li>
                  {(() => {
                    // El plan actual muestra el tope real del negocio; los demás, el que mande el panel.
                    const n = isCurrent ? (agentsMax ?? p.maxAgents) : p.maxAgents;
                    return n ? <li>{`${n} agente${n === 1 ? "" : "s"} de IA`}</li> : null;
                  })()}
                  <li className="text-muted-foreground">{p.autoRenew ? "Se renueva automáticamente" : "Pago único"}</li>
                </ul>
                <Button className="mt-4" variant={isCurrent ? "outline" : "default"} disabled={busy !== null} onClick={() => void pay(p.id)}>
                  {busy === p.id ? "Abriendo pago…" : isCurrent ? "Renovar este plan" : "Elegir y pagar"}
                </Button>
              </div>
            );
          })}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">Pago seguro con Stripe. Al confirmarse, tu plan se actualiza solo.</p>
      </CardContent>
    </Card>
  );
}

export function AccountStatusClient() {
  const [status, setStatus] = useState<Status | null>(null);
  const [plans, setPlans] = useState<PayablePlan[]>([]);
  const [paid, setPaid] = useState<"ok" | "cancelado" | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get("pago");
    const returned = flag === "ok" || flag === "cancelado" ? flag : null;
    setPaid(returned);
    let cancelled = false;
    const load = async () => {
      const res = await fetch("/api/account/billing").catch(() => null);
      if (!res?.ok) {
        if (!cancelled) setFailed(true);
        return null;
      }
      const s = ((await res.json()) as { status: Status }).status;
      if (!cancelled) setStatus(s);
      return s;
    };
    void (async () => {
      const first = await load();
      const pr = await fetch("/api/account/plans").catch(() => null);
      if (pr?.ok && !cancelled) setPlans(((await pr.json()) as { plans: PayablePlan[] }).plans);
      // Volviendo de Stripe el webhook tarda unos segundos: se refresca el estado hasta ver el pago nuevo.
      if (returned === "ok" && first) {
        for (let i = 0; i < 6 && !cancelled; i++) {
          await new Promise((r) => setTimeout(r, 3000));
          const s = await load();
          if (s && s.payments[0]?.folio !== first.payments[0]?.folio) break;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) return <p className="text-sm text-destructive">No se pudo cargar el estado de tu cuenta.</p>;
  if (!status) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  const b = banner(status);
  return (
    <div className="space-y-4">
      <div className={cn("rounded-lg border p-4", b.tone)}>
        <p className="text-base font-bold">{b.title}</p>
        <p className="mt-0.5 text-sm">{b.text}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tu plan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Plan</span>
              <span className="font-semibold">{status.planName ?? "Personalizado"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Monto</span>
              <span className="font-semibold">
                {money(status.planAmountCents, status.planCurrency)}
                {cycleSuffix(status.billingCycle)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Próximo pago</span>
              <span className="font-semibold">{status.billingCycle === "vitalicio" ? "Nunca vence" : date(status.nextPaymentDueAt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Último pago</span>
              <span className="font-semibold">{date(status.lastPaymentAt)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Lo que incluye</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Usage label="Cuentas de equipo" current={status.users.current} max={status.users.max} />
            <Usage label="Sucursales" current={status.locations.current} max={status.locations.max} />
            {status.agents && <Usage label="Agentes de IA" current={status.agents.current} max={status.agents.max} />}
            {plans.length === 0 && status.billingCycle !== "vitalicio" && <p className="text-xs text-muted-foreground">Para ampliar tu plan, contacta a tu proveedor.</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>WhatsApp</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            <OperatorText text="Uso del mes de tu número de WhatsApp. Lo que pase de la bolsa gratis lo cobra Meta directamente a tu negocio; no se paga a {operador}." />
          </p>
          <WhatsappUsageCard />
        </CardContent>
      </Card>

      <AiUsageCard />

      {plans.length > 0 && status.billingCycle !== "vitalicio" && <PlanOptions plans={plans} current={status.planId} paid={paid} agentsMax={status.agents?.max ?? null} />}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>Historial de pagos</CardTitle>
          {status.payments.length > 0 && (
            <a
              href="/api/account/billing/statement"
              download
              className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
            >
              Descargar comprobante (PDF)
            </a>
          )}
        </CardHeader>
        <CardContent>
          {status.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no hay pagos registrados.</p>
          ) : (
            <div className="overflow-x-auto">
<table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-semibold">Folio</th>
                  <th className="py-2 pr-3 font-semibold">Fecha</th>
                  <th className="py-2 pr-3 font-semibold">Forma de pago</th>
                  <th className="py-2 text-right font-semibold">Monto</th>
                </tr>
              </thead>
              <tbody>
                {status.payments.map((p) => (
                  <tr key={p.folio} className="border-t">
                    <td className="py-2 pr-3">KVX-{String(p.folio).padStart(6, "0")}</td>
                    <td className="py-2 pr-3">{date(p.paidAt)}</td>
                    <td className="py-2 pr-3">{p.method ?? "—"}</td>
                    <td className="py-2 text-right font-semibold">{money(p.amountCents, p.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          )}
        </CardContent>
      </Card>

      <LegalCard />
    </div>
  );
}
