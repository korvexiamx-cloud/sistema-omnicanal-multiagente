import { describe, expect, it } from "vitest";
import {
  BUILTIN_ROLES,
  CAPABILITY_IDS,
  PAGE_IDS,
  RESERVED_PAGE_IDS,
  accessFromDefinition,
  builtinRole,
  isReadOnlyRole,
  pageForPath,
} from "@/lib/permissions";

const role = (k: string) => builtinRole(k)!;

describe("roles base (valores iniciales)", () => {
  it("Propietario y Administrador: todo y bloqueados", () => {
    for (const k of ["owner", "admin"]) {
      expect(role(k).locked).toBe(true);
      expect(new Set(role(k).capabilities)).toEqual(new Set(CAPABILITY_IDS));
      expect(new Set(role(k).pages)).toEqual(new Set(PAGE_IDS));
    }
  });

  it("Manager: sí maneja equipo, factura, cobra, tickets…; NO configura empresa ni IA", () => {
    const m = new Set(role("manager").capabilities);
    for (const c of ["team", "invoices", "payments", "tickets", "messages", "contacts_edit", "pipeline_edit", "agenda_edit", "audit_view", "bulk_messages"]) {
      expect(m.has(c as never), c).toBe(true);
    }
    for (const c of ["company_config", "ai_settings", "channels", "agent_catalog"]) {
      expect(m.has(c as never), c).toBe(false);
    }
    const pages = new Set(role("manager").pages);
    for (const p of ["settings-channels", "catalog", "settings-ai", "settings-company", "settings-templates"]) {
      expect(pages.has(p as never), p).toBe(false);
    }
  });

  it("Soporte: solo tickets/mensajes/contactos; sin Pipeline, Agente ni Configuración", () => {
    const r = role("support");
    expect(new Set(r.capabilities)).toEqual(new Set(["tickets", "tasks", "messages", "handoffs", "contacts_edit", "reports_fill"]));
    for (const p of ["pipeline", "agent", "settings-ai", "settings-channels"]) expect(r.pages).not.toContain(p);
    for (const p of ["dashboard", "contacts", "tickets", "tasks", "inbox", "atiendelo", "profile", "team-chat"]) expect(r.pages).toContain(p);
  });

  it("Ventas: factura, cobra, pipeline, agenda, difusión; sin mensajes ni tickets", () => {
    const r = role("sales");
    expect(r.capabilities).toContain("pipeline_edit");
    expect(r.capabilities).toContain("bulk_messages");
    expect(r.capabilities).not.toContain("messages");
    expect(r.capabilities).not.toContain("tickets");
    expect(r.pages).toContain("pipeline");
    expect(r.pages).not.toContain("inbox");
  });

  it("Usuario: solo consulta", () => {
    expect(isReadOnlyRole(role("user").capabilities)).toBe(true);
    expect(isReadOnlyRole(role("support").capabilities)).toBe(false);
  });

  it("ningún rol que no sea Propietario/Administrador recibe páginas reservadas", () => {
    for (const r of BUILTIN_ROLES.filter((x) => !x.locked)) {
      for (const p of RESERVED_PAGE_IDS) expect(r.pages, `${r.key}:${p}`).not.toContain(p);
    }
  });

  it("el rol de siempre (member) conserva el acceso que ya tenían los agentes", () => {
    const r = role("member");
    for (const p of ["inbox", "atiendelo", "team-chat", "pipeline", "contacts", "bookings", "tasks", "tags"]) expect(r.pages).toContain(p);
    for (const p of ["agent", "settings-ai", "payments", "reports", "dashboard", "settings-team"]) expect(r.pages).not.toContain(p);
    expect(r.capabilities).toContain("messages");
  });
});

describe("accessFromDefinition", () => {
  it("owner/admin siempre tienen todo, aunque el rol guardado diga otra cosa", () => {
    const a = accessFromDefinition("admin", { name: "x", capabilities: [], pages: [] });
    expect(a.full).toBe(true);
    expect(a.capabilities.has("ai_settings")).toBe(true);
  });
  it("un rol guardado con páginas reservadas NO las otorga", () => {
    const a = accessFromDefinition("member", { name: "Raro", capabilities: ["messages"], pages: ["inbox", "settings-roles", "settings-team"] });
    expect(a.pages.has("inbox")).toBe(true);
    expect(a.pages.has("settings-roles")).toBe(false);
    expect(a.pages.has("settings-team")).toBe(false);
  });
  it("valores desconocidos se descartan; sin fila cae al rol de siempre", () => {
    const a = accessFromDefinition("member", { name: "x", capabilities: ["messages", "hackear"], pages: ["inbox", "nada"] });
    expect([...a.capabilities]).toEqual(["messages"]);
    expect([...a.pages]).toEqual(["inbox"]);
    expect(accessFromDefinition("member", null).capabilities.has("messages")).toBe(true);
  });
});

describe("pageForPath", () => {
  it("resuelve la página más específica", () => {
    expect(pageForPath("/equipo/roles")?.id).toBe("settings-roles");
    expect(pageForPath("/canales/whatsapp/algo")?.id).toBe("settings-channels");
    expect(pageForPath("/payments")?.id).toBe("payments");
    expect(pageForPath("/nada")).toBeNull();
  });
});
