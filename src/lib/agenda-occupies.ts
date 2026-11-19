/**
 * PURA: ¿esta cita o bloqueo ocupa el calendario que se consulta?
 *  - Calendario de un LUGAR (`locationId`): sus reservas y cierres, más los
 *    cierres generales (bloqueos de todo el negocio). Las citas de personas NO
 *    ocupan el lugar: en una sucursal atienden varios a la vez.
 *  - Calendario de una persona (o el único): sus citas y lo que no es de nadie
 *    (bloqueos generales, citas de cuando había un solo calendario). Las
 *    reservas de un lugar NO ocupan a las personas.
 */
export function occupies(
  row: { kind: "session" | "block"; professionalId: string | null; locationId: string | null },
  who: {
    professionalId?: string | null;
    locationId?: string | null;
    /** Lugar donde atiende la persona: un cierre de ESE lugar también la ocupa a ella. */
    professionalLocationId?: string | null;
  }
): boolean {
  if (who.locationId) {
    if (row.locationId === who.locationId) return true;
    return row.kind === "block" && row.professionalId === null && row.locationId === null;
  }
  if (row.locationId !== null) {
    return row.kind === "block" && row.professionalId === null && who.professionalLocationId === row.locationId;
  }
  return who.professionalId === undefined || row.professionalId === null || row.professionalId === who.professionalId;
}
