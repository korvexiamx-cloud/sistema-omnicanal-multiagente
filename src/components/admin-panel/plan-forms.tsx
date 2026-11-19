"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { CYCLE_OPTIONS, cycleSuffix } from "@/lib/billing-cycle";
import { priceWithIvaLabel } from "@/lib/iva";
import { deletePlanAction, savePlanAction, syncPlanClientsAction, saveEnabledPlansAction, saveStripeKeyAction, saveWebhookSecretAction, disconnectStripeAction, deleteStripePaymentAction } from "@/app/(app)/admin/actions";
import { ActionForm, AutoForm, Field } from "@/components/admin-panel/forms";
import type { BillingPlan } from "@/server/admin/clients";

/** Planes del catálogo del operador y configuración de Stripe. */

/** Campos del plan, iguales al crear y al editar. */
function PlanFields({ plan }: { plan?: BillingPlan }) {
  const [cycle, setCycle] = useState<string>(plan?.billingCycle ?? "mensual");
  return (
    <>
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre"><Input name="name" defaultValue={plan?.name ?? ""} required maxLength={80} /></Field>
        <Field label="Precio (sin IVA)"><Input name="price" type="number" min={0} step="0.01" defaultValue={plan ? plan.priceCents / 100 : ""} required /></Field>
        <Field label="Moneda"><Input name="currency" defaultValue={plan?.currency ?? "MXN"} maxLength={10} /></Field>
        <Field label="Ciclo">
          <Select name="billingCycle" defaultValue={plan?.billingCycle ?? "mensual"} onChange={(e) => setCycle(e.target.value)}>
            <option value="">Sin ciclo</option>
            {CYCLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
        {cycle === "dias" && <Field label="Duración (días)"><Input name="durationDays" type="number" min={1} max={3650} defaultValue={plan?.durationDays ?? ""} placeholder="7" required /></Field>}
        <Field label="Tope de cuentas de equipo"><Input name="maxUsers" type="number" min={1} defaultValue={plan?.maxUsers ?? ""} placeholder="Sin límite" /></Field>
        <Field label="Tope de ubicaciones"><Input name="maxLocations" type="number" min={1} defaultValue={plan?.maxLocations ?? ""} placeholder="Sin límite" /></Field>
        <Field label="Agentes de IA"><Input name="maxAgents" type="number" min={1} max={50} defaultValue={plan?.maxAgents ?? 1} required /></Field>
      </div>
      <Field label="Descripción"><Input name="description" defaultValue={plan?.description ?? ""} maxLength={500} /></Field>
    </>
  );
}

export function PlanForm({ plan }: { plan?: BillingPlan }) {
  // Plan existente: autoguardado, sin botón. Plan nuevo: se crea con su botón (no se crea nada a medias).
  if (plan) {
    return (
      <AutoForm action={savePlanAction} className="space-y-4">
        <PlanFields plan={plan} />
      </AutoForm>
    );
  }
  return <NewPlanForm />;
}

function NewPlanForm() {
  const [nonce, setNonce] = useState(0);
  return (
    // Tras crear, el formulario se limpia por completo para dar de alta otro plan.
    <ActionForm key={nonce} action={savePlanAction} submit="Crear plan" onDone={() => setNonce((n) => n + 1)}>
      <PlanFields />
    </ActionForm>
  );
}

export function DeletePlan({ id, name, disabled }: { id: string; name: string; disabled: boolean }) {
  if (disabled) return <p className="text-xs text-text-2">Tiene clientes ligados: cámbialos de plan para poder eliminarlo.</p>;
  return (
    <ActionForm action={deletePlanAction} submit="Eliminar plan" danger confirm={{ title: "Eliminar plan", message: `Se elimina el plan «${name}». Ya no tiene clientes ligados.`, confirmLabel: "Eliminar" }}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

export function SyncPlanClients({ id, name, count }: { id: string; name: string; count: number }) {
  return (
    <ActionForm
      action={syncPlanClientsAction}
      submit="Aplicar a los clientes"
      confirm={{
        title: "Aplicar a los clientes",
        message: `Los ${count} cliente${count === 1 ? "" : "s"} de «${name}» recibirán los topes actuales del plan (cuentas de equipo, ubicaciones y agentes de IA). Si alguno tenía un tope distinto puesto a mano, se sustituye. No cambia cobros ni fechas.`,
        confirmLabel: "Aplicar",
      }}
    >
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

/* ───────────── Stripe ───────────── */

export function StripeKeyForm({ connected }: { connected: boolean }) {
  return (
    <ActionForm action={saveStripeKeyAction} submit={connected ? "Reemplazar llave" : "Conectar Stripe"} className="max-w-md">
      <Field label={connected ? "Reemplazar llave secreta" : "Llave secreta de Stripe"}>
        <Input className="font-mono" name="key" type="password" autoComplete="off" placeholder="sk_live_… o sk_test_…" required />
      </Field>
    </ActionForm>
  );
}

export function WebhookForm({ ready }: { ready: boolean }) {
  return (
    <ActionForm action={saveWebhookSecretAction} submit="Guardar secreto" className="max-w-md">
      <Field label={ready ? "Reemplazar secreto de firma" : "Secreto de firma del webhook"}>
        <Input className="font-mono" name="secret" type="password" autoComplete="off" placeholder="whsec_…" required />
      </Field>
    </ActionForm>
  );
}

export function EnabledPlansForm({ plans, enabled }: { plans: BillingPlan[]; enabled: string[] }) {
  return (
    <ActionForm action={saveEnabledPlansAction} submit="Guardar planes visibles">
      {plans.map((p) => {
        const sellable = p.priceCents >= 1000;
        return (
          <label key={p.id} className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="plan" value={p.id} defaultChecked={enabled.includes(p.id)} disabled={!sellable} />
            <span>
              <strong>{p.name}</strong>{" "}
              <span className="text-text-2">
                {priceWithIvaLabel(p.priceCents, p.currency)}{cycleSuffix(p.billingCycle, p.durationDays)}
                {p.billingCycle === "mensual" || p.billingCycle === "anual" ? " · renovación automática" : " · pago único"}
                {!sellable && " · precio demasiado bajo para cobrar en línea"}
              </span>
            </span>
          </label>
        );
      })}
    </ActionForm>
  );
}

export function DisconnectStripe() {
  return (
    <ActionForm
      action={disconnectStripeAction}
      submit="Desconectar Stripe"
      danger
      confirm={{ title: "Desconectar Stripe", message: "Se borran la llave y el secreto del webhook. Tus clientes dejarán de ver el pago en línea hasta que vuelvas a conectarlo.", confirmLabel: "Desconectar" }}
    >
      <span />
    </ActionForm>
  );
}

export function DeletePaymentButton({ refId, label }: { refId: string; label: string }) {
  return (
    <ActionForm
      action={deleteStripePaymentAction}
      submit="Eliminar"
      danger
      confirm={{ title: "Eliminar pago", message: `Se quita ${label} de Contabilidad. No reembolsa nada ni cambia el plan del cliente.`, confirmLabel: "Eliminar" }}
    >
      <input type="hidden" name="ref" value={refId} />
    </ActionForm>
  );
}

