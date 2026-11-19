import { apiError } from "@/lib/api";
import { normalizeAttributes } from "@/lib/catalog-attr";
import { cleanAttributes } from "@/lib/catalog-kinds";

type Attrs = Record<string, string | number | null>;

/**
 * Valida y normaliza los campos propios de un artículo según su tipo (fecha, monto, medida, duración, lista…).
 * Lo que ya estaba guardado y no cambió se respeta aunque sea texto libre antiguo; lo nuevo que no encaja responde
 * 422 con el motivo en español.
 */
export function checkCatalogAttributes(
  kind: string | null | undefined,
  incoming: Attrs,
  existing: Attrs | null | undefined,
  currency: string | null | undefined
): { ok: true; attributes: Attrs } | { ok: false; response: Response } {
  const result = normalizeAttributes(kind, cleanAttributes(incoming), existing ? cleanAttributes(existing) : null, {
    defaultCurrency: currency ?? undefined,
  });
  if (result.ok) return { ok: true, attributes: result.attributes };
  return { ok: false, response: apiError(422, "invalid_attributes", result.problems.map((p) => p.message).join(" ")) };
}
