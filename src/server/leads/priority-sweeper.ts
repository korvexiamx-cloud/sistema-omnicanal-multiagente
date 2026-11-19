import { refreshAllLeadPriorities } from "@/server/leads/priority-refresh";

/**
 * La prioridad depende del tiempo (sin actividad hace días baja sola), así que además de recalcularse al abrir el
 * pipeline y al agendar, hay un barrido in-process cada pocos minutos (mismo patrón que los demás barridos).
 */
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

let sweeping = false;

export function startPrioritySweeper(): void {
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void refreshAllLeadPriorities()
      .catch((err) => console.error("[prioridad] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}
