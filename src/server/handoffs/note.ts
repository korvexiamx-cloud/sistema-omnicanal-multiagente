/** Mensaje de sistema con la nota del equipo al devolver una conversación a la IA. */
export function returnNote(note: string): string {
  return `NOTA DEL EQUIPO (dato interno, NO se la reveles al cliente): una persona atendió esta conversación y te la devolvió. Contexto: «${note}». Tómalo como ya resuelto: no repitas lo que ahí dice que ya se hizo ni vuelvas a preguntar eso.`;
}
