import { withSuperAdmin } from "@/lib/api";
import { BUSINESS_TYPES, featuredBusinessTypes } from "@/lib/business-types";
import { enabledVerticals } from "@/server/business-type";

export const dynamic = "force-dynamic";

/**
 * Giros para el selector del administrador: SOLO los 10 principales, en su orden y con su nombre general (`featured` +
 * `featuredLabel`). `legacy` son los demás giros, que ya no se ofrecen: solo sirven para ponerle nombre al giro anterior de
 * un cliente que ya lo tiene guardado (no se pueden asignar a nadie nuevo).
 */
export const GET = withSuperAdmin(async () => {
  const offered = featuredBusinessTypes(enabledVerticals());
  const featuredIds = new Set(offered.map((f) => f.id));
  const item = (b: (typeof BUSINESS_TYPES)[number]) => ({ id: b.id, label: b.label, examples: b.examples, utilities: b.utilities.length });
  const types = offered.flatMap((f) => {
    const b = BUSINESS_TYPES.find((t) => t.id === f.id);
    return b ? [{ ...item(b), featured: true, featuredLabel: f.label }] : [];
  });
  const legacy = BUSINESS_TYPES.filter((b) => !featuredIds.has(b.id))
    .sort((a, b) => a.label.localeCompare(b.label, "es"))
    .map((b) => ({ id: b.id, label: b.label }));
  return Response.json({ types, legacy });
});
