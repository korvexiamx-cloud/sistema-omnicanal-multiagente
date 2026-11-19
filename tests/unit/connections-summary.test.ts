import { describe, expect, it } from "vitest";
import { summarizeConnections, type OrgConnections } from "@/server/admin/connections";

const base = (id: string, patch: Partial<OrgConnections> = {}): OrgConnections => ({
  organizationId: id,
  organizationName: id,
  whatsapp: null,
  messenger: null,
  instagram: null,
  ...patch,
});

describe("summarizeConnections", () => {
  it("cuenta negocios por canal y los que piden reconectar", () => {
    const rows: OrgConnections[] = [
      base("a", {
        whatsapp: { displayPhoneNumber: "+52 686", verifiedName: "A", wabaId: "w", phoneNumberId: "p", status: "connected", updatedAt: "" },
        instagram: { username: "a", igUserId: "1", source: "meta", status: "reconnect_required", updatedAt: "" },
      }),
      base("b", { messenger: { pageName: "B", pageId: "9", source: "meta", status: "connected", updatedAt: "" } }),
      base("c"),
    ];
    expect(summarizeConnections(rows)).toEqual({
      organizations: 3,
      whatsapp: 1,
      messenger: 1,
      instagram: 1,
      needReconnect: 1,
    });
  });

  it("sin negocios todo es cero", () => {
    expect(summarizeConnections([])).toEqual({ organizations: 0, whatsapp: 0, messenger: 0, instagram: 0, needReconnect: 0 });
  });
});
