import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getOperator } from "@/lib/operator";
import { prepareLogo } from "@/server/admin/pdf-image";
import { buildStatementPdf, type StatementData } from "@/server/admin/statement-pdf";

/** El emisor del estado de cuenta es el operador de la instancia (`lib/operator.ts`). */
const issuer = () => {
  const o = getOperator();
  return { name: o.name, tradeName: o.name, email: o.email, phone: o.phone };
};
const ISSUER_LOGO = join(process.cwd(), "public", "brand", "brand-logo-completo.png");
const DAY_MS = 86_400_000;

function folioLabel(n: number): string {
  return `KVX-${String(n).padStart(6, "0")}`;
}

function slug(s: string): string {
  return (
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "cliente"
  );
}

/** Arma el estado de cuenta de una organización-cliente y lo devuelve como PDF. */
export async function getClientStatementPdf(
  organizationId: string,
  _adminUserId: string
): Promise<{ pdf: Buffer; filename: string } | null> {
  const db = getDb();
  const [org] = await db
    .select({
      id: schema.organization.id,
      name: schema.organization.name,
      createdAt: schema.organization.createdAt,
      status: schema.organization.status,
      planAmountCents: schema.organization.planAmountCents,
      planCurrency: schema.organization.planCurrency,
      planCatalogItemId: schema.organization.planCatalogItemId,
      billingCycle: schema.organization.billingCycle,
      nextPaymentDueAt: schema.organization.nextPaymentDueAt,
      ownerName: schema.user.name,
      ownerEmail: schema.user.email,
    })
    .from(schema.organization)
    .leftJoin(
      schema.member,
      and(eq(schema.member.organizationId, schema.organization.id), eq(schema.member.role, "owner"))
    )
    .leftJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!org) return null;

  let planName: string | null = null;
  if (org.planCatalogItemId) {
    const [item] = await db
      .select({ name: schema.billingPlan.name })
      .from(schema.billingPlan)
      .where(eq(schema.billingPlan.id, org.planCatalogItemId))
      .limit(1);
    planName = item?.name ?? null;
  }

  // Emisor fijo: la empresal operador con su logo completo (no el nombre de la organización del admin).
  const logoBytes = await readFile(ISSUER_LOGO).catch(() => null);
  const logo: StatementData["logo"] = logoBytes ? prepareLogo(logoBytes) : null;

  const rows = await db
    .select()
    .from(schema.clientPayment)
    .where(eq(schema.clientPayment.organizationId, organizationId))
    .orderBy(desc(schema.clientPayment.paidAt));

  const now = new Date();
  const days = org.nextPaymentDueAt
    ? Math.ceil((org.nextPaymentDueAt.getTime() - now.getTime()) / DAY_MS)
    : null;
  let statusLabel = "Al corriente";
  let statusTone: StatementData["statusTone"] = "ok";
  if (org.status === "suspended") {
    statusLabel = "Servicio suspendido";
    statusTone = "bad";
  } else if (days !== null && days < 0) {
    statusLabel = `Pago vencido hace ${-days} ${-days === 1 ? "día" : "días"}`;
    statusTone = "bad";
  } else if (days !== null && days <= 7) {
    statusLabel = `Por vencer en ${days} ${days === 1 ? "día" : "días"}`;
    statusTone = "warn";
  }

  const stamp = now.toISOString().slice(0, 10);
  const data: StatementData = {
    issuerName: issuer().name,
    issuerTradeName: issuer().tradeName,
    issuerEmail: issuer().email,
    issuerPhone: issuer().phone,
    issuedAt: now,
    statementNumber: `EC-${stamp.replaceAll("-", "")}-${org.id.slice(-4).toUpperCase()}`,
    client: {
      name: org.name,
      ownerName: org.ownerName,
      ownerEmail: org.ownerEmail,
      createdAt: org.createdAt,
    },
    plan: {
      name: planName,
      amountCents: org.planAmountCents,
      currency: org.planCurrency ?? "MXN",
      cycle: org.billingCycle,
    },
    statusLabel,
    statusTone,
    logo,
    nextPaymentDueAt: org.nextPaymentDueAt,
    payments: rows.map((p) => ({
      folio: folioLabel(p.folio),
      paidAt: p.paidAt,
      concept: p.planName ?? planName ?? "Servicio",
      periodFrom: p.periodFrom,
      periodTo: p.periodTo,
      method: p.method,
      amountCents: p.amountCents,
      currency: p.currency,
    })),
  };

  return {
    pdf: buildStatementPdf(data),
    filename: `estado-de-cuenta-${slug(org.name)}-${stamp}.pdf`,
  };
}
