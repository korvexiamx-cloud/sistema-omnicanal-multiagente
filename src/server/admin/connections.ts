import { asc } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

type ConnectionStatus = "connected" | "reconnect_required";

export type OrgConnections = {
  organizationId: string;
  organizationName: string;
  whatsapp: {
    displayPhoneNumber: string | null;
    verifiedName: string | null;
    wabaId: string;
    phoneNumberId: string;
    status: ConnectionStatus;
    updatedAt: string;
  } | null;
  messenger: {
    pageName: string | null;
    pageId: string | null;
    source: "meta";
    status: ConnectionStatus;
    updatedAt: string;
  } | null;
  instagram: {
    username: string | null;
    igUserId: string;
    source: "meta";
    status: ConnectionStatus;
    updatedAt: string;
  } | null;
};

/**
 * Qué tiene conectado cada negocio de la instancia (WhatsApp, Messenger, Instagram), para el súper-admin en «App de
 * Meta». NUNCA incluye tokens ni secretos: solo identificadores públicos y el estado. Cuatro consultas planas, sin N+1.
 */
export async function listConnections(): Promise<OrgConnections[]> {
  const db = getDb();
  const [orgs, wa, fb, ig] = await Promise.all([
    db
      .select({ id: schema.organization.id, name: schema.organization.name })
      .from(schema.organization)
      .orderBy(asc(schema.organization.name)),
    db
      .select({
        organizationId: schema.metaCredentials.organizationId,
        displayPhoneNumber: schema.metaCredentials.displayPhoneNumber,
        verifiedName: schema.metaCredentials.verifiedName,
        wabaId: schema.metaCredentials.wabaId,
        phoneNumberId: schema.metaCredentials.phoneNumberId,
        status: schema.metaCredentials.status,
        updatedAt: schema.metaCredentials.updatedAt,
      })
      .from(schema.metaCredentials),
    db
      .select({
        organizationId: schema.messengerCredentials.organizationId,
        pageName: schema.messengerCredentials.pageName,
        pageId: schema.messengerCredentials.pageId,
        source: schema.messengerCredentials.source,
        status: schema.messengerCredentials.status,
        updatedAt: schema.messengerCredentials.updatedAt,
      })
      .from(schema.messengerCredentials),
    db
      .select({
        organizationId: schema.instagramCredentials.organizationId,
        username: schema.instagramCredentials.username,
        igUserId: schema.instagramCredentials.igUserId,
        source: schema.instagramCredentials.source,
        status: schema.instagramCredentials.status,
        updatedAt: schema.instagramCredentials.updatedAt,
      })
      .from(schema.instagramCredentials),
  ]);

  const waBy = new Map(wa.map((r) => [r.organizationId, r]));
  const fbBy = new Map(fb.map((r) => [r.organizationId, r]));
  const igBy = new Map(ig.map((r) => [r.organizationId, r]));

  return orgs.map((o) => {
    const w = waBy.get(o.id);
    const m = fbBy.get(o.id);
    const i = igBy.get(o.id);
    return {
      organizationId: o.id,
      organizationName: o.name,
      whatsapp: w
        ? {
            displayPhoneNumber: w.displayPhoneNumber,
            verifiedName: w.verifiedName,
            wabaId: w.wabaId,
            phoneNumberId: w.phoneNumberId,
            status: w.status,
            updatedAt: w.updatedAt.toISOString(),
          }
        : null,
      messenger: m
        ? {
            pageName: m.pageName,
            pageId: m.pageId,
            source: m.source,
            status: m.status,
            updatedAt: m.updatedAt.toISOString(),
          }
        : null,
      instagram: i
        ? {
            username: i.username,
            igUserId: i.igUserId,
            source: i.source,
            status: i.status,
            updatedAt: i.updatedAt.toISOString(),
          }
        : null,
    };
  });
}

/** Resumen para la cabecera: cuántos negocios tienen cada canal y cuántos piden reconectar. */
export function summarizeConnections(rows: OrgConnections[]): {
  organizations: number;
  whatsapp: number;
  messenger: number;
  instagram: number;
  needReconnect: number;
} {
  let needReconnect = 0;
  for (const r of rows) {
    for (const c of [r.whatsapp, r.messenger, r.instagram]) if (c?.status === "reconnect_required") needReconnect += 1;
  }
  return {
    organizations: rows.length,
    whatsapp: rows.filter((r) => r.whatsapp).length,
    messenger: rows.filter((r) => r.messenger).length,
    instagram: rows.filter((r) => r.instagram).length,
    needReconnect,
  };
}
