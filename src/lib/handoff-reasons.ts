/**
 * Motivo de un escalamiento a humano, en lenguaje llano. Vive en `lib/` porque
 * lo leen la cola «Atiéndelo» (cliente) y el aviso por Telegram (servidor).
 */
export const HANDOFF_REASON_LABEL: Record<string, string> = {
  cliente: "Pidió hablar con una persona",
  modelo: "La IA no supo o decidió escalar",
  hostilidad: "Queja o enojo del cliente",
  error: "Error del proveedor de IA",
  baja: "Pidió no recibir más mensajes",
  pago: "Va a pagar: atención personal",
  ventana: "Ventana de 24 h cerrada",
  manual_reply: "Handoff manual: alguien tomó el chat",
};

export function handoffReasonLabel(reason: string | null | undefined): string | null {
  return reason ? (HANDOFF_REASON_LABEL[reason] ?? "Pasó a una persona") : null;
}

