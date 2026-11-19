/**
 * Limitación de tasa in-process por clave (IP) con ventana deslizante
 * (FR-062). Suficiente para el monolito de una instancia; sin Redis
 * (Constitución II).
 */

type Bucket = number[]; // timestamps (ms) de los intentos

const globalForRl = globalThis as unknown as {
  __crmRateLimit?: Map<string, Bucket>;
};

const MAX_KEYS_BEFORE_SWEEP = 5_000;
// 25 h: hay topes con ventana de un día; barrer antes reiniciaría su cuenta.
const STALE_AFTER_MS = 25 * 60 * 60_000;

function sweepStale(buckets: Map<string, Bucket>, now: number): void {
  for (const [k, b] of buckets) {
    const last = b[b.length - 1];
    if (last === undefined || now - last > STALE_AFTER_MS) buckets.delete(k);
  }
}

function store(): Map<string, Bucket> {
  if (!globalForRl.__crmRateLimit) {
    globalForRl.__crmRateLimit = new Map();
  }
  return globalForRl.__crmRateLimit;
}

type RateLimitResult = { allowed: boolean; remaining: number };

export function checkRateLimit(
  key: string,
  opts: { windowMs: number; max: number },
  now: number = Date.now()
): RateLimitResult {
  const buckets = store();
  const cutoff = now - opts.windowMs;
  // Las claves nunca se borraban (solo se filtraban al leerlas): quien rotara visitante o IP hacía crecer el mapa sin
  // límite. Pasado un tamaño, se barren las claves cuyo último intento ya salió de TODA ventana en uso (25 h).
  if (buckets.size > MAX_KEYS_BEFORE_SWEEP) sweepStale(buckets, now);
  const bucket = (buckets.get(key) ?? []).filter((t) => t > cutoff);

  if (bucket.length >= opts.max) {
    buckets.set(key, bucket);
    return { allowed: false, remaining: 0 };
  }
  bucket.push(now);
  buckets.set(key, bucket);
  return { allowed: true, remaining: opts.max - bucket.length };
}

/** ¿La clave ya agotó su cupo? Consulta sin consumir un intento. */
export function isRateLimited(
  key: string,
  opts: { windowMs: number; max: number },
  now: number = Date.now()
): boolean {
  const cutoff = now - opts.windowMs;
  const bucket = (store().get(key) ?? []).filter((t) => t > cutoff);
  return bucket.length >= opts.max;
}

/** Solo para tests. */
export function resetRateLimit(): void {
  store().clear();
}

/** 10 intentos / 10 minutos por IP en login y registro (FR-062). */
export const AUTH_RATE_LIMIT = { windowMs: 10 * 60 * 1000, max: 10 };
