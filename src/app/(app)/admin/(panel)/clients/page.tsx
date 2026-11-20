import type { Metadata } from "next";
import Link from "next/link";
import { cycleSuffix } from "@/lib/billing-cycle";
import { priceWithIvaLabel } from "@/lib/iva";
import { clientState, daysUntil, dueLabel, remindersFor, type ClientState } from "@/lib/client-state";
import { listClientMembers, listClientOrganizations, type ClientOrganization, type ClientMember } from "@/server/admin/clients";
import { listOperatorPlans } from "@/server/admin/operator-plans";
import { listBusinessTypeOptions } from "@/server/admin/ops";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CreateClientForm } from "@/components/admin-panel/client-forms";
import { DeletePlan, PlanForm, SyncPlanClients } from "@/components/admin-panel/plan-forms";
import { Card2, Empty, PageBody, Panel, Stat, Stats, StateBadge, fmtDate, tableWrap, td, th } from "@/components/admin-panel/ui";

import { requirePanelPage } from "@/server/admin/guard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Clientes" };

const FILTERS = [
  { id: "todas", label: "Todas" },
  { id: "activas", label: "Activas" },
  { id: "vencidas", label: "Vencidas" },
  { id: "por-vencer", label: "Por vencer" },
  { id: "sin-plan", label: "Sin plan" },
  { id: "suspendidas", label: "Suspendidas" },
] as const;
type FilterId = (typeof FILTERS)[number]["id"];

function matches(s: ClientState, f: FilterId): boolean {
  switch (f) {
    case "activas": return s === "active" || s === "soon";
    case "vencidas": return s === "overdue";
    case "por-vencer": return s === "soon";
    case "sin-plan": return s === "noplan";
    case "suspendidas": return s === "suspended";
    default: return true;
  }
}

const of = (used: number | undefined, max: number | null | undefined) => `${used ?? 0} de ${max ?? "∞"}`;
const nameOf = (c: Pick<ClientOrganization, "brandName" | "name">) => c.brandName?.trim() || c.name;
const price = (c: ClientOrganization) =>
  c.planAmountCents == null ? "—" : `${(c.planAmountCents / 100).toLocaleString("es-MX", { style: "currency", currency: c.planCurrency || "MXN" })}${cycleSuffix(c.billingCycle)}`;
const mb = (n: number) => (n / 1048576 >= 1024 ? `${(n / 1073741824).toFixed(2)} GB` : `${(n / 1048576).toFixed(1)} MB`);

const SUBTABS = [
  { id: "lista", label: "Clientes", href: "/admin/clients" },
  { id: "crear", label: "Crear cliente", href: "/admin/clients?tab=crear" },
  { id: "planes", label: "Planes", href: "/admin/clients?tab=planes" },
];

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; estado?: string; tab?: string }> }) {
  await requirePanelPage(); // el layout no se re-ejecuta al navegar: cada página se protege sola
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().toLowerCase();
  const filter = (FILTERS.find((f) => f.id === sp.estado)?.id ?? "todas") as FilterId;
  const tab = sp.tab === "crear" ? "crear" : sp.tab === "planes" ? "planes" : "lista";

  const [all, plans] = await Promise.all([listClientOrganizations(), listOperatorPlans()]);
  const states = new Map(all.map((c) => [c.id, clientState(c)]));
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  // ID estable: orden de registro (el más antiguo es #1).
  const idOf = new Map([...all].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((c, i) => [c.id, i + 1]));
  const rows = all
    .filter((c) => matches(states.get(c.id)!, filter))
    .filter((c) => !q || `${c.brandName ?? ""} ${c.name} ${c.ownerEmail ?? ""} ${c.ownerName ?? ""}`.toLowerCase().includes(q));
  const count = (f: FilterId) => all.filter((c) => matches(states.get(c.id)!, f)).length;
  const reminders = remindersFor(all.map((c) => ({ ...c, name: nameOf(c) })));

  // Subcuentas = cuentas de equipo que el cliente creó (todas menos el dueño).
  const subs = new Map<string, ClientMember[]>();
  if (tab === "lista") {
    const lists = await Promise.all(rows.map((c) => listClientMembers(c.id)));
    rows.forEach((c, i) => subs.set(c.id, (lists[i] ?? []).filter((m) => m.role !== "owner")));
  }
  const href = (estado: string) => {
    const p = new URLSearchParams();
    if (estado !== "todas") p.set("estado", estado);
    if (sp.q) p.set("q", sp.q);
    const qs = p.toString();
    return `/admin/clients${qs ? `?${qs}` : ""}`;
  };

  return (
    <PageBody>
      <nav aria-label="Clientes" className="flex flex-wrap gap-2">
        {SUBTABS.map((t) => (
          <Link key={t.id} href={t.href} aria-current={tab === t.id ? "page" : undefined} className={`rounded-full border px-3 py-1 text-sm font-semibold ${tab === t.id ? "border-brand bg-brand-soft text-brand-text" : "text-text-2 hover:text-foreground"}`}>
            {t.label}{t.id === "lista" ? ` (${all.length})` : t.id === "planes" ? ` (${plans.length})` : ""}
          </Link>
        ))}
      </nav>

      {tab === "planes" ? (
        <div className="space-y-4">
          <Panel title="Crear plan"><PlanForm /></Panel>
          {plans.map((p) => (
            <Panel
              key={p.id}
              title={p.name}
              meta={<span>{priceWithIvaLabel(p.priceCents, p.currency)}{cycleSuffix(p.billingCycle, p.durationDays)} · {p.maxAgents} agente{p.maxAgents === 1 ? "" : "s"} · {p.clientCount} cliente{p.clientCount === 1 ? "" : "s"}</span>}
            >
              <PlanForm plan={p} />
              <div className="flex flex-wrap gap-6 border-t pt-4">
                <SyncPlanClients id={p.id} name={p.name} count={p.clientCount} />
                <DeletePlan id={p.id} name={p.name} disabled={p.clientCount > 0} />
              </div>
            </Panel>
          ))}
          {plans.length === 0 && <Empty>Todavía no hay planes. Crea el primero arriba.</Empty>}
        </div>
      ) : tab === "crear" ? (
        <Card2 title="Crear cliente"><CreateClientForm types={listBusinessTypeOptions().types} /></Card2>
      ) : (
        <>
          <Stats>
            <Stat label="Total" value={String(all.length)} />
            <Stat label="Vencidas" value={String(count("vencidas"))} tone={count("vencidas") > 0 ? "bad" : undefined} />
            <Stat label="Por vencer" value={String(count("por-vencer"))} tone={count("por-vencer") > 0 ? "warn" : undefined} />
            <Stat label="Sin plan" value={String(count("sin-plan"))} />
            <Stat label="Suspendidas" value={String(count("suspendidas"))} />
          </Stats>

          {reminders.length > 0 && (
            <Card2 title={`Avisos de vencimiento (${reminders.length})`}>
              <ul className="divide-y text-sm">
                {reminders.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link href={`/admin/clients/${r.id}`} className="font-semibold hover:underline">{r.name}</Link>
                    <span className="flex items-center gap-2">
                      <Badge variant={r.level === "vencido" ? "destructive" : r.level === "7" ? "secondary" : "warning"}>{dueLabel(r.days)}</Badge>
                      {r.email && <a className="text-brand-text underline" href={`mailto:${encodeURIComponent(r.email)}`}>Escribir</a>}
                    </span>
                  </li>
                ))}
              </ul>
            </Card2>
          )}

          <Card2 title={`Lista de clientes · ${rows.length} de ${all.length}`}>
            <form method="get" role="search" className="flex gap-2">
              {filter !== "todas" && <input type="hidden" name="estado" value={filter} />}
              <Input name="q" type="search" defaultValue={sp.q ?? ""} placeholder="Buscar por cuenta, dueño o correo…" aria-label="Buscar clientes" />
              <Button type="submit" variant="outline">Buscar</Button>
            </form>
            <nav aria-label="Filtrar por estado" className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-text-2">Estado:</span>
              {FILTERS.map((f) => (
                <Link key={f.id} href={href(f.id)} aria-current={filter === f.id ? "true" : undefined} className={`rounded-full border px-3 py-0.5 ${filter === f.id ? "border-brand bg-brand-soft text-brand-text" : "text-text-2 hover:text-foreground"}`}>
                  {f.label} <span className="text-xs">{count(f.id)}</span>
                </Link>
              ))}
            </nav>

            {rows.length === 0 ? (
              <Empty>{all.length === 0 ? <>Todavía no hay clientes. <Link href="/admin/clients?tab=crear" className="underline">Crea el primero</Link>.</> : "No hay clientes que coincidan con ese filtro."}</Empty>
            ) : (
              <div className={tableWrap}>
                <table className="w-full min-w-[820px]">
                  <thead className="bg-subtle">
                    <tr>
                      <th className={th}>ID</th><th className={th}>Cuenta</th><th className={th}>Plan</th><th className={th}>Estado</th><th className={th}>Vence</th>
                      <th className={th}>Agentes</th><th className={th}>Ubicaciones</th><th className={th}>Actividad</th><th className={th}>Archivos</th><th className={th}><span className="sr-only">Acciones</span></th>
                    </tr>
                  </thead>
                  {rows.map((c) => {
                    const s = states.get(c.id)!;
                    const days = c.nextPaymentDueAt && c.billingCycle !== "vitalicio" ? daysUntil(c.nextPaymentDueAt) : null;
                    const children = subs.get(c.id) ?? [];
                    return (
                      <tbody key={c.id} className="border-t">
                        <tr>
                          <td className={`${td} text-text-2`}>#{idOf.get(c.id)}</td>
                          <td className={td}>
                            <Link href={`/admin/clients/${c.id}`} className="flex items-center gap-2">
                              <ContactAvatar name={nameOf(c)} seed={c.id} size="sm" />
                              <span><strong className="block">{nameOf(c)}</strong><span className="text-xs text-text-2">{c.ownerEmail ?? "—"}</span></span>
                            </Link>
                            {children.length > 0 && <span className="mt-1 block text-xs text-text-2">{children.length} subcuenta{children.length === 1 ? "" : "s"}: {children.map((m) => m.name || m.email).join(", ")}</span>}
                          </td>
                          <td className={td}>{(c.planCatalogItemId && planName.get(c.planCatalogItemId)) || price(c)}</td>
                          <td className={td}><StateBadge state={s} /></td>
                          <td className={td}>
                            {c.billingCycle === "vitalicio" ? "Nunca" : c.nextPaymentDueAt ? fmtDate(c.nextPaymentDueAt) : "—"}
                            {days !== null && s !== "suspended" && <span className={`block text-xs ${days < 0 ? "text-danger-text" : "text-text-2"}`}>{dueLabel(days)}</span>}
                          </td>
                          <td className={td}>{of(c.currentAgentCount, c.maxAgents)}</td>
                          <td className={td}>{of(c.currentLocationCount, c.maxLocations)}</td>
                          <td className={td}>{c.lastLoginAt ? fmtDate(c.lastLoginAt) : "Nunca"}<span className="block text-xs text-text-2">Registro {fmtDate(c.createdAt)}</span></td>
                          <td className={td} title={`${c.mediaCount} archivos`}>{mb(c.storageBytes)}</td>
                          <td className={`${td} whitespace-nowrap`}>
                            <a className="mr-2 text-sm underline" href={`/api/admin/clients/${c.id}/statement`} target="_blank" rel="noreferrer" title="Estado de cuenta (PDF)">PDF</a>
                            <Link className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground" href={`/admin/clients/${c.id}`}>Administrar</Link>
                          </td>
                        </tr>
                      </tbody>
                    );
                  })}
                </table>
              </div>
            )}
          </Card2>
        </>
      )}
    </PageBody>
  );
}
