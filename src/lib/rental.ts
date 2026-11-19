/** Total de una reserva de un lugar: tarifa por hora × duración, redondeado al centavo. */
export function rentalTotalCents(hourlyPriceCents: number, minutes: number): number {
  return Math.round((hourlyPriceCents * minutes) / 60);
}

export function formatMoney(cents: number, currency = "MXN"): string {
  return `${(cents / 100).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`.replace(/^/, "$");
}

/** "60 min", "1 h 30 min", "2 h". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
