import { describe, expect, it } from "vitest";
import { createSerialQueue, DeadlineError, QueueFullError, withTimeout } from "@/server/documents/queue";
import { frameTimes, mergeFrameTexts, sniffVideoContainer } from "@/server/documents/video";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("cola serial con descarte", () => {
  it("corre de uno en uno y en orden", async () => {
    const q = createSerialQueue({ maxPending: 10 });
    let running = 0;
    let maxRunning = 0;
    const order: number[] = [];
    const job = (n: number) => async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await sleep(10);
      order.push(n);
      running--;
      return n;
    };
    const results = await Promise.all([1, 2, 3, 4].map((n) => q.run(job(n))));
    expect(results).toEqual([1, 2, 3, 4]);
    expect(order).toEqual([1, 2, 3, 4]);
    expect(maxRunning).toBe(1);
    expect(q.pending).toBe(0);
  });

  it("descarta lo que pasa del tope y una falla no envenena la cola", async () => {
    const q = createSerialQueue({ maxPending: 2 });
    const a = q.run(async () => {
      await sleep(20);
      throw new Error("falló");
    });
    const b = q.run(async () => "b");
    await expect(q.run(async () => "c")).rejects.toBeInstanceOf(QueueFullError);
    await expect(a).rejects.toThrow("falló");
    await expect(b).resolves.toBe("b");
    await expect(q.run(async () => "d")).resolves.toBe("d");
  });

  it("withTimeout rechaza con DeadlineError y limpia su temporizador", async () => {
    await expect(withTimeout(sleep(200), 10)).rejects.toBeInstanceOf(DeadlineError);
    await expect(withTimeout(Promise.resolve(5), 1000)).resolves.toBe(5);
  });
});

describe("piezas puras del video", () => {
  it("reparte los fotogramas por la parte analizada, máx. 8 y nunca al final exacto", () => {
    expect(frameTimes(0.5)).toHaveLength(1);
    expect(frameTimes(6)).toHaveLength(2);
    const long = frameTimes(500);
    expect(long).toHaveLength(8);
    expect(Math.max(...long)).toBeLessThan(180);
    expect(long).toEqual([...long].sort((a, b) => a - b));
  });

  it("une el texto de varios fotogramas sin renglones repetidos", () => {
    const merged = mergeFrameTexts(["Pago aprobado\nMonto $850.00", "Monto $850.00\nFolio ABC123", "Pago aprobado"]);
    expect(merged.split("\n")).toEqual(["Pago aprobado", "Monto $850.00", "Folio ABC123"]);
  });

  it("reconoce el contenedor por los bytes y separa HEIC y audio", () => {
    const ftyp = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(20)]);
    expect(sniffVideoContainer(ftyp("isom"))).toBe("mov");
    expect(sniffVideoContainer(ftyp("qt  "))).toBe("mov");
    expect(sniffVideoContainer(ftyp("3gp4"))).toBe("mov");
    expect(sniffVideoContainer(ftyp("heic"))).toBe("imagen_no_soportada");
    expect(sniffVideoContainer(ftyp("M4A "))).toBe("audio");
    expect(sniffVideoContainer(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toBe("matroska");
    expect(sniffVideoContainer(Buffer.from("hola"))).toBeNull();
  });
});
