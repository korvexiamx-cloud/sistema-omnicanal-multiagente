"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CYCLE_OPTIONS, cycleSuffix } from "@/lib/billing-cycle";
import { priceWithIvaLabel } from "@/lib/iva";
import { FISH_MODELS } from "@/lib/fish-models";
import {
  createClientAction,
  createMemberAction,
  deleteClientAction,
  markClientPaidAction,
  setAiMultiplierAction,
  setBusinessTypeAction,
  setChannelsAction,
  setClientAiKeyAction,
  setClientFishKeyAction,
  setClientPlansAction,
  setClientSourcesAction,
  setClientSuspendedAction,
  setFishVoiceAction,
  setMaxAgentsAction,
  setMaxLocationsAction,
  setVisibilityAction,
  setVoiceMultiplierAction,
  updateBillingAction,
  updateMemberAction,
} from "@/app/(app)/admin/actions";
import { ActionForm, AutoForm, Field, FormMsg, PasswordField, hintCls } from "@/components/admin-panel/forms";
import type { ClientOrganization, BillingPlan, ClientMember } from "@/server/admin/clients";
import type { BusinessTypeOption } from "@/server/admin/ops";
import { useActionState } from "react";
import type { ClientResult } from "@/app/(app)/admin/actions";

/** Formularios de la ficha de un cliente. Cada uno llama a una acción de servidor que usa directamente `server/admin/*`. */

const CHANNELS = [
  { id: "whatsapp", label: "WhatsApp" },
  { id: "instagram", label: "Instagram" },
  { id: "messenger", label: "Messenger" },
  { id: "telegram", label: "Telegram" },
  { id: "email", label: "Correo" },
  { id: "webchat", label: "Chat web" },
];

const stack = "space-y-4";
const grid = "grid gap-4 sm:grid-cols-2";

export function CreateClientForm({ types }: { types: BusinessTypeOption[] }) {
  return (
    <ActionForm action={createClientAction} submit="Crear cliente">
      <div className={grid}>
        <Field label="Nombre del negocio"><Input name="businessName" required maxLength={120} /></Field>
        <Field label="Nombre del dueño"><Input name="ownerName" required maxLength={120} /></Field>
        <Field label="Correo del dueño"><Input name="ownerEmail" type="email" required maxLength={254} /></Field>
        <PasswordField name="ownerPassword" label="Contraseña inicial" />
        <Field label="Giro del negocio" hint="Opcional. Sin giro, el CRM funciona genérico.">
          <Select name="businessType" defaultValue="">
            <option value="">Sin elegir (genérico)</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.featuredLabel ?? t.label}</option>)}
          </Select>
        </Field>
      </div>
    </ActionForm>
  );
}

export function ClientActions({ id, suspended, suggestedDue }: { id: string; suspended: boolean; suggestedDue: string }) {
  return (
    <div className={stack}>
      <ActionForm action={markClientPaidAction} submit="Registrar pago">
        <input type="hidden" name="id" value={id} />
        <div className={grid}>
          <Field label="Próximo pago"><Input name="nextPaymentDueAt" type="date" defaultValue={suggestedDue} /></Field>
          <Field label="Método"><Input name="method" maxLength={40} placeholder="Transferencia, efectivo…" /></Field>
        </div>
        {suspended && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="reactivate" value="1" defaultChecked /> Reactivar el servicio al registrar el pago
          </label>
        )}
      </ActionForm>
      <ActionForm
        action={setClientSuspendedAction}
        submit={suspended ? "Reactivar servicio" : "Suspender servicio"}
        danger={!suspended}
        confirm={suspended ? undefined : { message: "El negocio dejará de poder usar el CRM hasta que lo reactives. ¿Suspender el servicio?", confirmLabel: "Suspender" }}
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="suspend" value={suspended ? "0" : "1"} />
        {!suspended && <Field label="Motivo (se le muestra al negocio)"><Input name="reason" maxLength={500} /></Field>}
      </ActionForm>
    </div>
  );
}

/** Eliminar a un cliente suspendido: tres confirmaciones (casilla, diálogo y el nombre exacto). */
export function DeleteClient({ id, name }: { id: string; name: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <div className="space-y-3 rounded-md border border-danger-soft bg-danger-tint p-4">
      <p className="text-sm font-semibold text-danger-text">Eliminar a este cliente</p>
      <p className="text-sm text-text-2">Borra el negocio y todo lo suyo (conversaciones, contactos, archivos y cuentas). No se puede deshacer.</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={armed} onChange={(e) => setArmed(e.target.checked)} /> Entiendo que es permanente
      </label>
      {armed && (
        <ActionForm
          action={deleteClientAction}
          submit="Eliminar para siempre"
          danger
          confirm={{ message: `¿Eliminar a «${name}» con todos sus datos? Esta acción no se puede deshacer.`, confirmLabel: "Eliminar", title: "Eliminar cliente" }}
        >
          <input type="hidden" name="id" value={id} />
          <Field label={`Escribe el nombre exacto: ${name}`}><Input name="confirmName" required autoComplete="off" /></Field>
        </ActionForm>
      )}
    </div>
  );
}

export function BusinessTypeForm({ c, types }: { c: ClientOrganization; types: BusinessTypeOption[] }) {
  const [value, setValue] = useState(c.businessType ?? "");
  const current = types.find((t) => t.id === value);
  return (
    <AutoForm action={setBusinessTypeAction} className={stack}>
      <input type="hidden" name="id" value={c.id} />
      <Field
        label="Giro del negocio"
        hint={`${current ? `${current.examples} · ${current.utilities} herramienta(s) en su menú.` : "Sin giro, el CRM funciona genérico."} El cliente no puede cambiarlo. Si su agente está en blanco, se llena con la base del giro.`}
      >
        <Select name="businessType" value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Sin elegir (genérico)</option>
          {types.map((t) => <option key={t.id} value={t.id}>{t.featuredLabel ?? t.label}</option>)}
          {c.businessType && !types.some((t) => t.id === c.businessType) && <option value={c.businessType}>{c.businessType} (giro anterior)</option>}
        </Select>
      </Field>
    </AutoForm>
  );
}

export function BillingForm({ c, plans }: { c: ClientOrganization; plans: BillingPlan[] }) {
  const [planId, setPlanId] = useState(c.planCatalogItemId ?? "");
  // El plan que ya quedó guardado: sirve para saber si el siguiente guardado es un cambio de plan (recalcula el próximo pago).
  const [prevPlanId, setPrevPlanId] = useState(c.planCatalogItemId ?? "");
  const plan = plans.find((p) => p.id === planId);
  const limit = (n: number | null) => (n == null ? "Sin límite" : String(n));
  return (
    <AutoForm action={updateBillingAction} className={stack} onSaved={() => setPrevPlanId(planId)}>
      <input type="hidden" name="id" value={c.id} />
      <input type="hidden" name="prevPlanId" value={prevPlanId} />
      <div className={grid}>
        <Field label="Plan del catálogo">
          <Select name="planCatalogItemId" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">Precio personalizado</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {priceWithIvaLabel(p.priceCents, p.currency)}</option>)}
          </Select>
        </Field>
        {plan ? (
          <div className="text-sm text-text-2">
            <p className="font-semibold text-foreground">Resumen del plan</p>
            {priceWithIvaLabel(plan.priceCents, plan.currency)}{cycleSuffix(plan.billingCycle, plan.durationDays)} · {plan.currency}<br />
            Cuentas de equipo: {limit(plan.maxUsers)} · Ubicaciones: {limit(plan.maxLocations)} · Agentes de IA: {plan.maxAgents}<br />
            Ahora tiene {c.currentUserCount} cuenta(s)
          </div>
        ) : (
          <>
            <Field label="Monto"><Input name="amount" type="number" min={0} step="0.01" defaultValue={c.planAmountCents == null ? "" : c.planAmountCents / 100} placeholder="Sin plan" /></Field>
            <Field label="Moneda"><Input name="currency" defaultValue={c.planCurrency ?? "MXN"} maxLength={10} /></Field>
            <Field label="Ciclo">
              <Select name="billingCycle" defaultValue={c.billingCycle ?? ""}>
                <option value="">Sin ciclo</option>
                {CYCLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </Field>
            <Field label="Tope de cuentas de equipo" hint={`Ahora tiene ${c.currentUserCount}`}>
              <Input name="maxUsers" type="number" min={1} defaultValue={c.maxUsers ?? ""} placeholder="Sin límite" />
            </Field>
            <Field label="Tope de ubicaciones"><Input name="maxLocations" type="number" min={1} defaultValue={c.maxLocations ?? ""} placeholder="Sin límite" /></Field>
          </>
        )}
        {plan?.billingCycle !== "vitalicio" && (
          <Field label="Próximo pago">
            <Input key={c.nextPaymentDueAt ?? "sin-fecha"} name="nextPaymentDueAt" type="date" defaultValue={c.nextPaymentDueAt?.slice(0, 10) ?? ""} />
          </Field>
        )}
      </div>
      <Field label="Notas de cobro"><Textarea name="notes" defaultValue={c.billingNotes ?? ""} maxLength={2000} /></Field>
    </AutoForm>
  );
}

export function ClientPlansForm({ id, plans, general, own }: { id: string; plans: BillingPlan[]; general: string[]; own: string[] | null }) {
  const [custom, setCustom] = useState(own !== null);
  const shown = custom ? own ?? general : general;
  return (
    <AutoForm action={setClientPlansAction} className={stack}>
      <input type="hidden" name="id" value={id} />
      <label className="flex items-start gap-2 text-sm">
        <input type="radio" name="mode" value="general" checked={!custom} onChange={() => setCustom(false)} />
        <span><strong>Los generales</strong> <span className="text-text-2">· los mismos que ven todos los clientes (Formato de pago → Planes)</span></span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="radio" name="mode" value="custom" checked={custom} onChange={() => setCustom(true)} />
        <span><strong>Elegir para este cliente</strong></span>
      </label>
      {custom && (
        <div className="space-y-2">
          {plans.map((p) => {
            const sellable = p.priceCents >= 1000;
            return (
              <label key={p.id} className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="plan" value={p.id} defaultChecked={shown.includes(p.id)} disabled={!sellable} />
                <span>
                  <strong>{p.name}</strong>{" "}
                  <span className="text-text-2">
                    {priceWithIvaLabel(p.priceCents, p.currency)}{cycleSuffix(p.billingCycle, p.durationDays)}
                    {!sellable && " · precio demasiado bajo para cobrar en línea"}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      )}
    </AutoForm>
  );
}

export function CreateMemberForm({ clientId, clientName }: { clientId: string; clientName: string }) {
  return (
    <ActionForm action={createMemberAction} submit="Crear cuenta de equipo">
      <input type="hidden" name="id" value={clientId} />
      <input type="hidden" name="businessName" value={clientName} />
      <div className={grid}>
        <Field label="Nombre"><Input name="name" required maxLength={120} /></Field>
        <Field label="Correo"><Input name="email" type="email" required maxLength={254} /></Field>
        <PasswordField name="password" label="Contraseña inicial" />
        <Field label="Rol">
          <Select name="role" defaultValue="member">
            <option value="member">Equipo</option>
            <option value="admin">Administrador</option>
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="ignoreLimit" value="1" /> Crearla aunque pase el tope de cuentas de su plan
      </label>
    </ActionForm>
  );
}

function MemberRow({ clientId, m }: { clientId: string; m: ClientMember }) {
  const [state, run, pending] = useActionState<ClientResult, FormData>(updateMemberAction, null);
  const role = m.role === "owner" ? "Dueño" : m.role === "admin" ? "Administrador" : "Equipo";
  return (
    <div className="grid items-center gap-3 rounded-md border p-3 sm:grid-cols-[1fr_1.2fr_auto]">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-sm">{m.name}</strong>
        <Badge variant="secondary">{role}</Badge>
        <Badge variant={m.disabled ? "destructive" : "success"}>{m.disabled ? "Sin acceso" : "Con acceso"}</Badge>
      </div>
      <AutoForm action={updateMemberAction} blurOnly>
        <input type="hidden" name="id" value={clientId} />
        <input type="hidden" name="userId" value={m.userId} />
        <Input name="email" type="email" defaultValue={m.email} required maxLength={254} aria-label={`Correo de ${m.name}`} />
      </AutoForm>
      <form action={run}>
        <input type="hidden" name="id" value={clientId} />
        <input type="hidden" name="userId" value={m.userId} />
        <input type="hidden" name="disabled" value={m.disabled ? "0" : "1"} />
        <Button type="submit" size="sm" variant={m.disabled ? "default" : "outline"} disabled={pending}>
          {m.disabled ? "Activar acceso" : "Desactivar acceso"}
        </Button>
      </form>
      <div className="sm:col-span-3"><FormMsg s={state} /></div>
    </div>
  );
}

export function MembersList({ clientId, members }: { clientId: string; members: ClientMember[] }) {
  if (members.length === 0) return <p className={hintCls}>Este cliente no tiene cuentas.</p>;
  return <div className="space-y-3">{members.map((m) => <MemberRow key={m.userId} clientId={clientId} m={m} />)}</div>;
}

const SOURCE_LABELS: Record<string, string> = {
  pendiente: "Sin elegir (no hay IA hasta que elija)",
  own: "Su propia llave",
  operator: "La del operador (se le cobra aparte)",
};

/** Quién paga la IA y la voz. «Como siempre» = negocio anterior al autoservicio (su llave si la tiene, si no la de la instancia). */
export function SourceForm({ c }: { c: ClientOrganization }) {
  const options = (
    <>
      <option value="">Como siempre (negocio anterior)</option>
      {Object.entries(SOURCE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </>
  );
  return (
    <AutoForm action={setClientSourcesAction} className={stack}>
      <input type="hidden" name="id" value={c.id} />
      <Field label="¿Quién paga la IA?"><Select name="aiSource" defaultValue={c.aiSource ?? ""}>{options}</Select></Field>
      <Field label="¿Quién paga la voz?" hint="Con «su propia llave» nunca se usa la del operador. La key de Fish Audio solo la carga el operador.">
        <Select name="voiceSource" defaultValue={c.voiceSource ?? ""}>{options}</Select>
      </Field>
    </AutoForm>
  );
}

function KeyForm({ action, c, ok, label, placeholder, badge, save }: { action: typeof setClientAiKeyAction; c: ClientOrganization; ok: boolean; label: string; placeholder: string; badge: string; save: string }) {
  const [state, run, pending] = useActionState<ClientResult, FormData>(action, null);
  return (
    <form action={run} className={stack}>
      <input type="hidden" name="id" value={c.id} />
      <Badge variant={ok ? "success" : "secondary"}>{badge}</Badge>
      <Field label={label}><Input name="apiKey" type="password" autoComplete="off" placeholder={placeholder} /></Field>
      <FormMsg s={state} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{pending ? "Guardando…" : save}</Button>
        <Button type="submit" name="clear" value="1" variant="outline" formNoValidate disabled={pending}>Quitar key</Button>
      </div>
    </form>
  );
}

export function AiKeyForm({ c }: { c: ClientOrganization }) {
  return <KeyForm action={setClientAiKeyAction} c={c} ok={c.aiKeyConfigured} label="API key de IA de este cliente (OpenAI)" placeholder="sk-…" badge={c.aiKeyConfigured ? "API de IA asignada" : "Sin API asignada: usa la de la instancia"} save="Guardar key" />;
}

export function FishKeyForm({ c }: { c: ClientOrganization }) {
  return <KeyForm action={setClientFishKeyAction} c={c} ok={c.fishKeyConfigured} label="API key de Fish Audio de este cliente" placeholder="Pega la key" badge={c.fishKeyConfigured ? "Fish Audio asignado" : "Sin key de Fish Audio"} save="Guardar key de Fish" />;
}

function MultiplierForm({ action, id, label, value }: { action: typeof setAiMultiplierAction; id: string; label: string; value: number }) {
  return (
    <AutoForm action={action} className={stack}>
      <input type="hidden" name="id" value={id} />
      <Field label={label}><Input className="w-32" name="multiplier" type="number" min={1} max={50} step="0.05" defaultValue={value} /></Field>
    </AutoForm>
  );
}

export const AiMultiplierForm = ({ c }: { c: ClientOrganization }) => <MultiplierForm action={setAiMultiplierAction} id={c.id} label="Multiplicador de la API de IA" value={c.aiCostMultiplier ?? 1} />;
export const VoiceMultiplierForm = ({ c }: { c: ClientOrganization }) => <MultiplierForm action={setVoiceMultiplierAction} id={c.id} label="Multiplicador de la voz (Fish Audio)" value={c.voiceCostMultiplier ?? 1} />;

/** Voz de Fish Audio de este cliente: su ID (se copia de fish.audio) y el modelo. Se guarda sola. */
export function FishVoiceForm({ c, voice }: { c: ClientOrganization; voice: { fishVoiceId: string | null; fishModel: string | null } | null }) {
  return (
    <AutoForm action={setFishVoiceAction} className={stack}>
      <input type="hidden" name="id" value={c.id} />
      <Field label="ID de la voz (Fish Audio)" hint={`${voice?.fishVoiceId ? `Voz actual: ${voice.fishVoiceId}.` : "Sin voz elegida."} El ID está en la página de la voz en fish.audio.`}>
        <Input name="fishVoiceId" defaultValue={voice?.fishVoiceId ?? ""} maxLength={200} placeholder="Pega el ID de la voz" autoComplete="off" />
      </Field>
      <Field label="Modelo de voz">
        <Select className="w-48" name="fishModel" defaultValue={voice?.fishModel ?? ""}>
          <option value="">Predeterminado</option>
          {FISH_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
      </Field>
    </AutoForm>
  );
}

export function ChannelsForm({ id, enabled }: { id: string; enabled: string[] | null }) {
  return (
    <AutoForm action={setChannelsAction} className={stack}>
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-4">
        {CHANNELS.map((ch) => (
          <label key={ch.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="channels" value={ch.id} defaultChecked={enabled === null || enabled.includes(ch.id)} />
            {ch.label}
          </label>
        ))}
      </div>
    </AutoForm>
  );
}

export function VisibilityForm({ c }: { c: ClientOrganization }) {
  return (
    <AutoForm action={setVisibilityAction} className={stack}>
      <input type="hidden" name="id" value={c.id} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="ai" value="1" defaultChecked={c.aiSettingsEnabled} /> Aprobar la pestaña Voz (consumo del mes y notas de voz)
      </label>
    </AutoForm>
  );
}

export function LimitsForm({ c }: { c: ClientOrganization }) {
  return (
    <div className={grid}>
      <AutoForm action={setMaxAgentsAction} className={stack}>
        <input type="hidden" name="id" value={c.id} />
        <Field label="Agentes de IA que puede tener" hint={`Ahora tiene ${c.currentAgentCount ?? 1} de ${c.maxAgents ?? 1}.`}>
          <Input className="w-32" name="maxAgents" type="number" min={1} max={50} step={1} defaultValue={c.maxAgents ?? 1} required />
        </Field>
      </AutoForm>
      <AutoForm action={setMaxLocationsAction} className={stack}>
        <input type="hidden" name="id" value={c.id} />
        <Field label="Ubicaciones que puede dar de alta" hint={`Ahora tiene ${c.currentLocationCount ?? 0} de ${c.maxLocations ?? "sin límite"}.`}>
          <Input className="w-32" name="maxLocations" type="number" min={1} max={500} step={1} defaultValue={c.maxLocations ?? ""} placeholder="Sin límite" />
        </Field>
      </AutoForm>
    </div>
  );
}
