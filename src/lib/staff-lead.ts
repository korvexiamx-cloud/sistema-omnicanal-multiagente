/**
 * Una persona del equipo no es prospecto. Si ya tenía un trato (se creó antes de registrarla en el equipo) se quita
 * del pipeline, pero SOLO si el trato está vacío: con monto, historial de servicios o un cobro de por medio hay datos
 * del negocio que no se borran en automático (se queda y el dueño decide).
 */
export function canDropStaffLead(lead: {
  amountCents: number | null;
  items: number;
  paymentLinks: number;
  stageKind: "open" | "won" | "lost";
}): boolean {
  return (
    lead.stageKind === "open" &&
    (lead.amountCents === null || lead.amountCents === 0) &&
    lead.items === 0 &&
    lead.paymentLinks === 0
  );
}
