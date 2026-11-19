/**
 * Bitácora: cómo se muestra y se exporta cada entrada. Parte PURA (sin base de datos) para probarla: etiquetas y
 * categoría por acción, detalle legible (sin «note: null» ni listas crudas) y el CSV.
 */

export type AuditCategory = "equipo" | "clientes" | "canales" | "cobros" | "catalogo" | "chats" | "servicio" | "citas";

export const AUDIT_CATEGORY_LABEL: Record<AuditCategory, string> = {
  equipo: "Equipo y roles",
  clientes: "Clientes y contactos",
  citas: "Citas",
  canales: "Canales",
  cobros: "Cobros",
  catalogo: "Catálogo",
  chats: "Conversaciones",
  servicio: "Servicio",
};

export const AUDIT_ACTIONS: Record<string, { label: string; category: AuditCategory }> = {
  "team_member.role_changed": { label: "Cambió el rol de un miembro del equipo", category: "equipo" },
  "role.created": { label: "Creó un rol", category: "equipo" },
  "role.duplicated": { label: "Duplicó un rol", category: "equipo" },
  "role.updated": { label: "Editó un rol", category: "equipo" },
  "role.deleted": { label: "Eliminó un rol", category: "equipo" },
  "contact.block": { label: "Bloqueó a un contacto", category: "clientes" },
  "contact.unblock": { label: "Desbloqueó a un contacto", category: "clientes" },
  "contact.merge": { label: "Unió dos contactos", category: "clientes" },
  "whatsapp.credentials_saved": { label: "Guardó o actualizó la conexión de WhatsApp", category: "canales" },
  "manual_payment.created": { label: "Registró un pago manual", category: "cobros" },
  "catalog_item.deleted": { label: "Eliminó un artículo del catálogo", category: "catalogo" },
  "contact.deleted": { label: "Eliminó un contacto", category: "clientes" },
  "lead.deleted": { label: "Eliminó un trato del pipeline", category: "clientes" },
  "booking.rescheduled": { label: "Movió una cita", category: "citas" },
  "booking.cancelled": { label: "Canceló una cita", category: "citas" },
  "booking.deleted": { label: "Borró una cita", category: "citas" },
  "booking.done": { label: "Marcó una cita como realizada", category: "citas" },
  "booking.no_show": { label: "Marcó que el cliente no llegó a su cita", category: "citas" },
  "invoice.updated": { label: "Editó un recibo o factura", category: "cobros" },
  "invoice.deleted": { label: "Eliminó un recibo o factura", category: "cobros" },
  "conversation.ai_toggled": { label: "Encendió o apagó la IA en un chat", category: "chats" },
  "conversation.assigned": { label: "Asignó o tomó un chat", category: "chats" },
  "ai.source_changed": { label: "Eligió quién paga la IA o la voz", category: "servicio" },
  "ai.key_saved": { label: "Guardó su propia llave de IA o de voz", category: "servicio" },
  "ai.key_removed": { label: "Quitó su propia llave de IA o de voz", category: "servicio" },
  "organization.suspended": { label: "Servicio de la organización pausado", category: "servicio" },
  "organization.reactivated": { label: "Servicio de la organización reactivado", category: "servicio" },
  "agent.created": { label: "Creó un agente de IA", category: "canales" },
  "agent.deleted": { label: "Borró un agente de IA", category: "canales" },
  "agent.channel_assigned": { label: "Cambió qué agente atiende un canal", category: "canales" },
  "agent.limit_changed": { label: "El operador cambió cuántos agentes de IA puede tener el negocio", category: "servicio" },
  "location.limit_changed": { label: "El operador cambió cuántas ubicaciones puede tener el negocio", category: "servicio" },
  "voice.settings_changed": { label: "El operador cambió las notas de voz del negocio", category: "servicio" },
  "organization.business_type_changed": { label: "Cambió el giro del negocio", category: "servicio" },
  "automation.flow_enabled": { label: "Encendió un flujo de automatización", category: "canales" },
  "automation.flow_disabled": { label: "Apagó un flujo de automatización", category: "canales" },
  "automation.flow_deleted": { label: "Eliminó un flujo de automatización", category: "canales" },
  "automation.macro_deleted": { label: "Eliminó una macro", category: "canales" },
};

/** Movimientos menores que no se muestran en el Historial (siguen guardados). */
export const AUDIT_HIDDEN_ACTIONS = [
  "conversation.ai_toggled",
  "conversation.assigned",
  "organization.business_type_changed",
];

export function actionLabel(action: string): string {
  return AUDIT_ACTIONS[action]?.label ?? action;
}

export function actionCategory(action: string): AuditCategory | null {
  return AUDIT_ACTIONS[action]?.category ?? null;
}

const ENTITY_LABEL: Record<string, string> = {
  contact: "Contacto",
  member: "Miembro",
  role: "Rol",
  organization: "Organización",
  meta_credentials: "Conexión de WhatsApp",
  manual_payment: "Pago",
  catalog_item: "Artículo",
  conversation: "Conversación",
};

export function entityTypeLabel(t: string): string {
  return ENTITY_LABEL[t] ?? t;
}

const KEY_LABEL: Record<string, string> = {
  reason: "Motivo",
  note: "Nota",
  member: "Miembro",
  from: "Antes",
  to: "Después",
  newRole: "Nuevo rol",
  roleId: "",
  name: "Nombre",
  duplicateId: "Contacto duplicado",
  movedMessages: "Mensajes movidos",
  capabilities: "Permisos",
  pages: "Páginas",
  amount: "Monto",
  method: "Método",
  contact: "Cliente",
  enabled: "Estado",
  assignedTo: "Asignado a",
  service: "Servicio",
  when: "Cuándo",
  phone: "Teléfono",
};

type DetailPart = { label: string; value: string };

function valueText(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (Array.isArray(v)) return v.length === 0 ? null : `${v.length}`;
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "object") return null;
  return String(v);
}

/** El detalle de una entrada como pares etiqueta/valor, sin lo vacío ni los ids internos. */
export function detailParts(metadata: Record<string, unknown> | null): DetailPart[] {
  if (!metadata) return [];
  const out: DetailPart[] = [];
  for (const [k, v] of Object.entries(metadata)) {
    const label = k in KEY_LABEL ? KEY_LABEL[k]! : k;
    if (label === "") continue; // ids internos que no le dicen nada a una persona
    const value = valueText(v);
    if (value !== null) out.push({ label, value });
  }
  return out;
}

export function detailText(metadata: Record<string, unknown> | null): string {
  return detailParts(metadata)
    .map((p) => `${p.label}: ${p.value}`)
    .join(" · ");
}

/* ---------------------------------- CSV ---------------------------------- */

type AuditCsvRow = {
  createdAt: string;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityLabel: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
};

/** Una celda de CSV: comillas dobles escapadas y, si empieza como fórmula (= + - @), se neutraliza para Excel. */
export function csvCell(raw: string | null | undefined): string {
  let s = raw ?? "";
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const AUDIT_CSV_HEADER = ["Fecha", "Quién", "Correo", "Acción", "Categoría", "Sobre", "Nombre", "Detalle", "ID"];

export function auditToCsv(rows: AuditCsvRow[]): string {
  const lines = [AUDIT_CSV_HEADER.map(csvCell).join(",")];
  for (const r of rows) {
    const cat = actionCategory(r.action);
    lines.push(
      [
        r.createdAt,
        r.actorName ?? (r.actorEmail ? "" : "Sistema"),
        r.actorEmail ?? "",
        actionLabel(r.action),
        cat ? AUDIT_CATEGORY_LABEL[cat] : "",
        entityTypeLabel(r.entityType),
        r.entityLabel ?? "",
        detailText(r.metadata),
        r.entityId ?? "",
      ]
        .map((c) => csvCell(c))
        .join(",")
    );
  }
  // BOM para que Excel abra los acentos bien.
  return `﻿${lines.join("\r\n")}\r\n`;
}
