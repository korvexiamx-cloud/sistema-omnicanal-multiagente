import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cycleSuffix, dueDateFor } from "@/lib/billing-cycle";
import { clientState, daysUntil, dueLabel } from "@/lib/client-state";
import { listClientMembers, listClientOrganizations } from "@/server/admin/clients";
import { listOperatorPlans } from "@/server/admin/operator-plans";
import { listBusinessTypeOptions } from "@/server/admin/ops";
import { getClientUsage } from "@/server/admin/usage-report";
import { clientPlanIds, stripeConfig } from "@/server/admin/stripe-config";
import { loadAudioSettings } from "@/server/ai/audio-settings";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import {
  AiKeyForm, AiMultiplierForm, BillingForm, BusinessTypeForm, ChannelsForm, ClientActions, ClientPlansForm, CreateMemberForm, DeleteClient,
  FishKeyForm, FishVoiceForm, LimitsForm, MembersList, SourceForm, VisibilityForm, VoiceMultiplierForm,
} from "@/components/admin-panel/client-forms";
import { UsageSummary } from "@/components/admin-panel/usage-summary";
import { Card2, PageBody, Panel, StateBadge, fmtDate, usd } from "@/components/admin-panel/ui";

import { requirePanelPage } from "@/server/admin/guard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cliente" };

const of = (used: number | undefined, max: number | null | undefined) => `${used ?? 0} de ${max ?? "sin límite"}`;

function Fact({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase text-text-2">{k}</dt>
      <dd className="text-sm font-semibold">{v}</dd>
      {sub && <span className="text-xs text-text-2">{sub}</span>}
    </div>
  );
}

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePanelPage(); // el layout no se re-ejecuta al navegar: cada página se protege sola
  const { id } = await params;
  const c = (await listClientOrganizations()).find((x) => x.id === id);
  if (!c) notFound();
  const [plans, members, usage, voice, own, cfg] = await Promise.all([
    listOperatorPlans(),
    listClientMembers(id),
    getClientUsage(id).catch(() => null),
    loadAudioSettings(id).catch(() => null),
    clientPlanIds(id),
    stripeConfig(),
  ]);
  const types = listBusinessTypeOptions().types;
  const plan = plans.find((p) => p.id === c.planCatalogItemId);
  const state = clientState(c);
  const name = c.brandName?.trim() || c.name;

  // Próxima fecha sugerida al registrar un pago: sigue la fecha vigente si aún no vence; si ya venció, cuenta desde hoy.
  const stillCurrent = c.nextPaymentDueAt && daysUntil(c.nextPaymentDueAt) >= 0;
  const suggestedDue = dueDateFor(c.billingCycle, plan?.durationDays, stillCurrent ? new Date(c.nextPaymentDueAt!) : new Date());
  const price =
    c.planAmountCents == null
      ? null
      : `${(c.planAmountCents / 100).toLocaleString("es-MX", { style: "currency", currency: c.planCurrency || "MXN" })}${cycleSuffix(c.billingCycle, plan?.durationDays)}`;
  const due = c.billingCycle === "vitalicio" ? "Nunca" : c.nextPaymentDueAt ? fmtDate(c.nextPaymentDueAt) : "—";
  const monthTotal = usage ? usage.ai.costUsd + (c.aiSettingsEnabled ? usage.voice.costUsd : 0) : 0;
  const voiceSettings = voice ? { fishVoiceId: voice.fish.voiceId, fishModel: voice.fish.model } : null;

  return (
    <PageBody>
      <Link href="/admin/clients" className="text-sm text-text-2 hover:text-foreground">← Clientes</Link>

      <Card2>
        <div className="flex flex-wrap items-center gap-3">
          <ContactAvatar name={name} seed={c.id} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold">{name}</h1>
            <p className="text-xs text-text-2">{c.ownerName ?? "—"} · {c.ownerEmail ?? "—"} · Registro {fmtDate(c.createdAt)} · Último ingreso {c.lastLoginAt ? fmtDate(c.lastLoginAt) : "nunca"}</p>
          </div>
          <StateBadge state={state} />
          <a className="rounded-full border px-3 py-1 text-sm font-semibold" href={`/api/admin/clients/${c.id}/statement`} target="_blank" rel="noreferrer">Estado de cuenta (PDF)</a>
        </div>
        {c.status === "suspended" && c.suspendedReason && <p className="rounded-md bg-warning-tint p-3 text-sm text-warning-text">Motivo de la suspensión: {c.suspendedReason}</p>}
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Fact k="Plan" v={(plan?.name ?? price) || "Sin plan"} sub={plan && price ? price : undefined} />
          <Fact k="Próximo pago" v={due} sub={c.billingCycle !== "vitalicio" && c.nextPaymentDueAt ? dueLabel(daysUntil(c.nextPaymentDueAt)) : undefined} />
          <Fact k="Cuentas de equipo" v={of(c.currentUserCount, c.maxUsers)} />
          <Fact k="Agentes de IA" v={of(c.currentAgentCount, c.maxAgents)} />
          <Fact k="Ubicaciones" v={of(c.currentLocationCount, c.maxLocations)} />
        </dl>
      </Card2>

      <h2 className="text-xs font-semibold uppercase text-text-2">Cobro y acceso</h2>
      <Panel title="Acceso y pagos" open>
        <ClientActions id={c.id} suspended={c.status === "suspended"} suggestedDue={suggestedDue} />
        {c.status === "suspended" && <DeleteClient id={c.id} name={name} />}
      </Panel>
      <Panel title="Giro del negocio"><BusinessTypeForm c={c} types={types} /></Panel>
      <Panel title="Plan y cobro"><BillingForm c={c} plans={plans} /></Panel>
      <Panel title="Planes para pago en línea" meta={<span>{own === null ? "Generales" : `${own.length} elegido${own.length === 1 ? "" : "s"}`}</span>}>
        <ClientPlansForm id={c.id} plans={plans} general={cfg.planIds} own={own} />
      </Panel>

      <h2 className="text-xs font-semibold uppercase text-text-2">Cuentas</h2>
      <Panel title="Cuentas y accesos" meta={<span>{members.length} cuenta{members.length === 1 ? "" : "s"}</span>}>
        <MembersList clientId={c.id} members={members} />
      </Panel>
      <Panel title="Crear cuenta de equipo"><CreateMemberForm clientId={c.id} clientName={name} /></Panel>
      <Panel title="Nombre de marca">
        <p className="text-sm"><strong>{c.brandName?.trim() || c.name}</strong></p>
        <p className="text-xs text-text-2">{c.brandName?.trim() ? "Lo escribió el cliente en Ajustes → Marca. Si lo cambia, aquí se actualiza solo." : "El cliente aún no define su marca: mientras tanto se usa el nombre de la cuenta."}</p>
      </Panel>

      <h2 className="text-xs font-semibold uppercase text-text-2">Agente de IA y consumo</h2>
      <Panel
        title="Consumo del mes y API de IA"
        meta={
          <>
            {c.aiSource === "pendiente" && <Badge variant="warning">IA sin elegir</Badge>}
            <Badge variant={c.aiKeyMode === "operator" ? "default" : "success"}>{c.aiKeyMode === "operator" ? "API del operador" : "API propia"}</Badge>
            {usage && <span>Mes: <strong>{usd(monthTotal)}</strong></span>}
          </>
        }
      >
        {usage ? <UsageSummary c={c} usage={usage} /> : <p className="text-sm text-danger-text">No se pudo leer el consumo.</p>}
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4"><SourceForm c={c} /><AiKeyForm c={c} /><AiMultiplierForm c={c} /></div>
          <div className="space-y-4"><FishKeyForm c={c} /><FishVoiceForm c={c} voice={voiceSettings} /><VoiceMultiplierForm c={c} /></div>
        </div>
      </Panel>

      <h2 className="text-xs font-semibold uppercase text-text-2">Funciones y límites</h2>
      <Panel title="Canales y funciones">
        <div className="space-y-4"><ChannelsForm id={c.id} enabled={c.enabledChannels} /><VisibilityForm c={c} /><LimitsForm c={c} /></div>
      </Panel>
    </PageBody>
  );
}
