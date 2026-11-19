import { describe, expect, it } from "vitest";
import { actionCategory, actionLabel, auditToCsv, csvCell, detailText } from "@/lib/audit-format";

describe("bitácora: detalle legible", () => {
  it("no muestra lo vacío ni los ids internos y traduce las etiquetas", () => {
    expect(detailText({ note: null, reason: "acoso" })).toBe("Motivo: acoso");
    expect(detailText({ member: "Ana", from: "member", to: "admin", roleId: "role_1" })).toBe("Miembro: Ana · Antes: member · Después: admin");
  });

  it("las listas se resumen en un conteo y los booleanos en Sí/No", () => {
    expect(detailText({ capabilities: ["a", "b", "c"], pages: [], enabled: false })).toBe("Permisos: 3 · Estado: No");
  });

  it("acciones conocidas con etiqueta y categoría; las desconocidas salen tal cual", () => {
    expect(actionLabel("contact.block")).toBe("Bloqueó a un contacto");
    expect(actionCategory("manual_payment.created")).toBe("cobros");
    expect(actionLabel("algo.raro")).toBe("algo.raro");
    expect(actionCategory("algo.raro")).toBeNull();
  });
});

describe("bitácora: CSV", () => {
  it("escapa comillas, comas y saltos de línea", () => {
    expect(csvCell('hola, "mundo"')).toBe('"hola, ""mundo"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });

  it("neutraliza fórmulas de Excel", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+52 664")).toBe("'+52 664");
  });

  it("arma encabezado, BOM y una fila por entrada", () => {
    const csv = auditToCsv([
      {
        createdAt: "2026-10-08T21:00:00.000Z",
        actorName: "Mario",
        actorEmail: "m@x.com",
        action: "contact.block",
        entityType: "contact",
        entityLabel: "Lety (lety@mail.com)",
        entityId: "ct_1",
        metadata: { reason: "acoso", note: null },
      },
      { createdAt: "2026-10-08T22:00:00.000Z", actorName: null, actorEmail: null, action: "organization.suspended", entityType: "organization", entityLabel: null, entityId: null, metadata: null },
    ]);
    expect(csv.startsWith("﻿Fecha,")).toBe(true);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("Bloqueó a un contacto");
    expect(lines[1]).toContain("Motivo: acoso");
    expect(lines[2]).toContain("Sistema");
  });
});
