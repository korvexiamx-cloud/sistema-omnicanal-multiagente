import { agendaEnabled } from "@/server/agenda/flag";
import { gcalConfigured } from "@/server/agenda/gcal/config";
import { syncLink } from "@/server/agenda/gcal/import";
import { listAllConnectedLinks } from "@/server/agenda/gcal/links";

/**
 * Barrido periódico in-process (sin cola externa — Constitución II): trae de
 * Google lo ocupado de cada calendario conectado. Cada 5 min; el agendado
 * además refresca la persona justo antes de confirmar (`refreshForProfessional`).
 */

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

let sweeping = false;

export function startGcalSweeper(): void {
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void runGcalSweep()
      .catch((err) => console.error("[gcal] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function runGcalSweep(): Promise<void> {
  if (!agendaEnabled() || !gcalConfigured()) return;
  const links = await listAllConnectedLinks();
  for (const link of links) {
    await syncLink(link);
  }
}
