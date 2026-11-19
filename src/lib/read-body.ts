/**
 * Lee el cuerpo de una petición con TOPE, en streaming. `req.arrayBuffer()`
 * carga TODO en memoria antes de que se pueda revisar el tamaño: un cuerpo de
 * 250 MB (o uno sin `Content-Length`) ya se comió la memoria cuando se rechaza.
 * Aquí se descarta por `Content-Length` sin leer nada y, si ese dato falta o
 * miente, se corta al pasar el tope.
 */

export class BodyTooLargeError extends Error {
  constructor(public maxBytes: number) {
    super(`El cuerpo pasa de ${maxBytes} bytes`);
  }
}

export async function readBodyCapped(req: Pick<Request, "headers" | "body">, maxBytes: number): Promise<Buffer> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError(maxBytes);
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new BodyTooLargeError(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  return Buffer.concat(chunks, total);
}
