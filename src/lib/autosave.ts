/**
 * Núcleo del autoguardado (sin React, para poder probarlo): debounce, un solo guardado en vuelo a la vez, nunca
 * guarda lo que ya está guardado, y el último valor siempre gana. El hook `useAutosave` es solo el pegamento.
 */
export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

type AutosaveOptions<T> = {
  /**
   * Devuelve true si se guardó. Lanzar o devolver false = error. Si el servidor normaliza lo guardado (ids nuevos,
   * textos recortados) devuelve `{ value }` con lo que quedó en pantalla: eso pasa a ser lo «ya guardado» y no se
   * vuelve a guardar.
   */
  save: (value: T) => Promise<boolean | { value: T }>;
  /** Espera tras el último cambio antes de guardar. */
  delay?: number;
  serialize?: (value: T) => string;
  onStatus?: (status: AutosaveStatus) => void;
};

export class AutosaveController<T> {
  private readonly save: (value: T) => Promise<boolean | { value: T }>;
  private readonly delay: number;
  private readonly serialize: (value: T) => string;
  private readonly onStatus: (status: AutosaveStatus) => void;

  private savedKey: string | null = null;
  private pending: { value: T; key: string } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private disposed = false;
  status: AutosaveStatus = "idle";

  constructor(opts: AutosaveOptions<T>) {
    this.save = opts.save;
    this.delay = opts.delay ?? 800;
    this.serialize = opts.serialize ?? ((v) => JSON.stringify(v));
    this.onStatus = opts.onStatus ?? (() => undefined);
  }

  private setStatus(s: AutosaveStatus) {
    if (this.status === s) return;
    this.status = s;
    if (!this.disposed) this.onStatus(s);
  }

  /** Lo que hay en pantalla YA es lo guardado (se acaba de cargar del servidor): no hay nada que guardar. */
  baseline(value: T): void {
    this.savedKey = this.serialize(value);
    this.pending = null;
    this.clearTimer();
    this.setStatus("idle");
  }

  /** Hay un valor nuevo en pantalla. Sin línea base previa, el primero se toma como línea base. */
  update(value: T): void {
    const key = this.serialize(value);
    if (this.savedKey === null) {
      this.savedKey = key;
      return;
    }
    if (key === this.savedKey && !this.inFlight) {
      this.pending = null;
      this.clearTimer();
      if (this.status === "pending") this.setStatus("idle");
      return;
    }
    this.pending = { value, key };
    this.setStatus("pending");
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, this.delay);
  }

  /** Guarda ya lo que esté pendiente (al salir de la pantalla, al pulsar «Reintentar»). */
  async flush(): Promise<void> {
    this.clearTimer();
    await this.run();
  }

  /** Cierra el controlador; si quedaba algo pendiente lo guarda sin esperar. */
  dispose(): void {
    this.clearTimer();
    const draining = this.pending ? this.run() : Promise.resolve();
    this.disposed = true;
    void draining;
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    if (this.inFlight) {
      // Ya hay un guardado en curso: al terminar vuelve a mirar si quedó algo más reciente.
      await this.inFlight;
      return;
    }
    const job = this.pending;
    if (!job || job.key === this.savedKey) {
      this.pending = null;
      return;
    }
    // El trabajo sale de «pendiente»: lo que llegue mientras se guarda es más nuevo y queda en `pending`.
    this.pending = null;
    this.inFlight = (async () => {
      this.setStatus("saving");
      let ok = false;
      let savedKey = job.key;
      try {
        const r = await this.save(job.value);
        ok = r !== false;
        if (typeof r === "object") savedKey = this.serialize(r.value);
      } catch {
        ok = false;
      }
      this.inFlight = null;
      if (ok) {
        this.savedKey = savedKey;
        if (this.pending && this.pending.key !== savedKey) {
          // Cambió mientras se guardaba: se guarda también lo más nuevo.
          this.setStatus("pending");
          this.clearTimer();
          this.timer = setTimeout(() => {
            this.timer = null;
            void this.run();
          }, this.delay);
        } else {
          this.pending = null;
          this.setStatus("saved");
        }
      } else {
        // Se conserva el trabajo (si nada más nuevo llegó) para poder reintentar con «Reintentar» (flush).
        this.pending ??= job;
        this.setStatus("error");
      }
    })();
    await this.inFlight;
  }
}

/**
 * Cuándo toma el hook la línea base: la primera vez que hay datos y cada vez que cambia `resetKey`. Un `resetKey`
 * ausente cuenta como una llave fija — antes `undefined` se guardaba como `null` y ya no coincidía consigo mismo, así
 * que la base se volvía a tomar en CADA cambio y nada se guardaba (Modo staff, Comportamiento, avisos…).
 */
export class BaselineGate {
  private key: string | number | undefined;
  private taken = false;

  /** true = hay que volver a tomar la línea base con el valor actual. */
  take(resetKey: string | number | undefined): boolean {
    if (this.taken && this.key === resetKey) return false;
    this.taken = true;
    this.key = resetKey;
    return true;
  }

  /** ¿Ya se tomó alguna línea base? Antes de eso no hay con qué comparar. */
  get ready(): boolean {
    return this.taken;
  }
}
