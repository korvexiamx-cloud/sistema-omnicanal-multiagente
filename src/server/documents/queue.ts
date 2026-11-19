/**
 * Cola serial (concurrencia 1) con descarte ordenado. El OCR (Tesseract en WASM) y ffmpeg pesan mucho en CPU y memoria:
 * correr varios a la vez en el mismo proceso que atiende el CRM lo ahogaría. Cada trabajo espera su turno; si ya hay
 * `maxPending` esperando, el nuevo se DESCARTA con `QueueFullError` (quien lo pidió sigue sin lectura, el mensaje no
 * se bloquea). In-process, sin colas externas (Constitución II).
 */

export class QueueFullError extends Error {
  constructor() {
    super("El sistema está leyendo muchos archivos a la vez.");
  }
}

export class DeadlineError extends Error {
  constructor(message = "La lectura tardó demasiado.") {
    super(message);
  }
}

export type SerialQueue = {
  run<T>(job: () => Promise<T>): Promise<T>;
  readonly pending: number;
};

export function createSerialQueue(opts: { maxPending: number }): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;
  return {
    run<T>(job: () => Promise<T>): Promise<T> {
      if (pending >= opts.maxPending) return Promise.reject(new QueueFullError());
      pending++;
      const result = tail.then(() => job());
      tail = result.then(
        () => undefined,
        () => undefined
      );
      return result.finally(() => {
        pending--;
      });
    },
    get pending() {
      return pending;
    },
  };
}

/** Falla con DeadlineError si pasó la hora límite (ms desde epoch). */
export function assertBeforeDeadline(deadlineAt: number): void {
  if (Date.now() >= deadlineAt) throw new DeadlineError();
}

/** Corre `p` pero no espera más de `ms`: pasado el plazo, rechaza con DeadlineError (el trabajo sigue por su cuenta). */
export function withTimeout<T>(p: Promise<T>, ms: number, message?: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError(message)), Math.max(1, ms));
    timer.unref?.();
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** La cola única de lectura pesada (OCR, PDF, Office, video). */
export const heavyQueue = createSerialQueue({ maxPending: 8 });
