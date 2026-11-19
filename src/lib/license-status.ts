/** Formato de la clave de licencia: `lic_` + 32 hex. Se valida ANTES de consultar la base. */
export const LICENSE_KEY_RE = /^lic_[0-9a-f]{32}$/;
export const isLicenseKey = (k: string): boolean => LICENSE_KEY_RE.test(k);

export type LicenseStatus = "active" | "grace" | "suspended";

type Due = { paused: boolean; dueDate: string; graceDays: number };

export const todayIso = (now = new Date()): string => now.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const graceUntil = (r: Pick<Due, "dueDate" | "graceDays">): string => addDays(r.dueDate, r.graceDays);

/** `active`: al día. `grace`: vencida dentro de los días de gracia. `suspended`: pausada a mano o fuera de gracia. */
export function effectiveStatus(r: Due, now = new Date()): LicenseStatus {
  if (r.paused) return "suspended";
  const t = todayIso(now);
  if (t <= r.dueDate) return "active";
  if (t <= graceUntil(r)) return "grace";
  return "suspended";
}

/** Vencimiento tras un pago: 30 días desde lo que sea más tarde, el vencimiento actual o hoy. */
export function dueAfterPayment(currentDue: string, now = new Date()): string {
  const t = todayIso(now);
  return addDays(currentDue > t ? currentDue : t, 30);
}
