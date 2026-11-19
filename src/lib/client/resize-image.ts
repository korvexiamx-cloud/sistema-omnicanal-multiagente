/**
 * Reduce una imagen en el navegador hasta que quepa bajo un límite de bytes.
 *
 * El icono de la marca/pestaña nunca se ve a más de 44px, así que subir un
 * logo de varios megapixeles no aporta nada — pero sí lo rechaza el límite
 * del servidor sin avisar bien por qué. Esto evita pedirle al negocio que
 * achique la imagen a mano: se reescala aquí mismo antes de subirla.
 */
export async function shrinkImageToLimit(
  file: File,
  maxBytes: number,
  maxDimension = 512
): Promise<Blob> {
  if (file.size <= maxBytes && !file.type.startsWith("image/svg")) {
    // Ya cabe: solo se reescala si además es más grande de lo que se
    // necesita, para no recomprimir un PNG chico que ya venía bien.
    const dims = await readDimensions(file);
    if (dims.width <= maxDimension && dims.height <= maxDimension) return file;
  }
  if (file.type === "image/svg+xml") return file; // vectorial: no aplica

  const img = await loadImage(file);
  let dim = Math.min(maxDimension, Math.max(img.width, img.height));

  for (let attempt = 0; attempt < 8; attempt++) {
    const scale = dim / Math.max(img.width, img.height);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    );
    if (blob && blob.size <= maxBytes) return blob;
    dim = Math.round(dim * 0.7);
    if (dim < 32) return blob ?? file;
  }
  return file;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen"));
    };
    img.src = url;
  });
}

async function readDimensions(file: File): Promise<{ width: number; height: number }> {
  const img = await loadImage(file);
  return { width: img.width, height: img.height };
}
