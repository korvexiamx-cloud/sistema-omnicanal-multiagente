"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import type { OrgConnections } from "@/server/admin/connections";

type Payload = {
  summary: { organizations: number; whatsapp: number; messenger: number; instagram: number; needReconnect: number };
  connections: OrgConnections[];
};

function StatusPill({ status }: { status: "connected" | "reconnect_required" }) {
  return status === "connected" ? (
    <Badge variant="success">Conectado</Badge>
  ) : (
    <Badge variant="warning">Reconectar</Badge>
  );
}

function Cell({ children }: { children: React.ReactNode }) {
  return <td className="px-3 py-2 align-top">{children}</td>;
}

const NONE = <span className="text-xs text-text-3">—</span>;

/**
 * App de Meta → «Conexiones de los clientes»: qué WhatsApp, página de Messenger y cuenta de Instagram tiene conectado
 * cada negocio de la instancia y en qué estado están. Solo identificadores públicos: jamás tokens.
 */
export function ConnectionsCard() {
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void fetch("/api/admin/meta/connections")
      .then((r) => (r.ok ? (r.json() as Promise<Payload>) : Promise.reject()))
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  const s = data?.summary;
  const summary = failed
    ? "No se pudieron cargar las conexiones"
    : s
      ? `${s.whatsapp} WhatsApp · ${s.messenger} Messenger · ${s.instagram} Instagram · ${s.organizations} negocios${
          s.needReconnect > 0 ? ` · ${s.needReconnect} por reconectar` : ""
        }`
      : "Cargando…";

  return (
    <CollapsibleSection title="Conexiones de los clientes" summary={summary}>
      {!data ? null : data.connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no hay negocios en esta instancia.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-text-3">
              <tr>
                <th className="px-3 py-2 font-medium">Negocio</th>
                <th className="px-3 py-2 font-medium">WhatsApp</th>
                <th className="px-3 py-2 font-medium">Messenger</th>
                <th className="px-3 py-2 font-medium">Instagram</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.connections.map((c) => (
                <tr key={c.organizationId}>
                  <Cell>
                    <span className="font-medium">{c.organizationName}</span>
                  </Cell>
                  <Cell>
                    {c.whatsapp ? (
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{c.whatsapp.displayPhoneNumber ?? c.whatsapp.phoneNumberId}</span>
                          <StatusPill status={c.whatsapp.status} />
                        </div>
                        {c.whatsapp.verifiedName && (
                          <span className="block text-xs text-text-3">{c.whatsapp.verifiedName}</span>
                        )}
                        <span className="block text-xs text-text-3">WABA {c.whatsapp.wabaId}</span>
                      </div>
                    ) : (
                      NONE
                    )}
                  </Cell>
                  <Cell>
                    {c.messenger ? (
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{c.messenger.pageName ?? c.messenger.pageId ?? "Página"}</span>
                          <StatusPill status={c.messenger.status} />
                        </div>
                        <span className="block text-xs text-text-3">
                          {c.messenger.source === "meta" ? "App propia de Meta" : "API unificada"}
                          {c.messenger.pageId ? ` · ${c.messenger.pageId}` : ""}
                        </span>
                      </div>
                    ) : (
                      NONE
                    )}
                  </Cell>
                  <Cell>
                    {c.instagram ? (
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{c.instagram.username ? `@${c.instagram.username}` : c.instagram.igUserId}</span>
                          <StatusPill status={c.instagram.status} />
                        </div>
                        <span className="block text-xs text-text-3">
                          {c.instagram.source === "meta" ? "App propia de Meta" : "API unificada"} · {c.instagram.igUserId}
                        </span>
                      </div>
                    ) : (
                      NONE
                    )}
                  </Cell>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </CollapsibleSection>
  );
}
