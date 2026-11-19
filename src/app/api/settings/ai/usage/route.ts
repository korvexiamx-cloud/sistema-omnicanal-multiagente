import { withManager } from "@/lib/api";
import { withIvaCents } from "@/lib/usage-charge";
import { getUsageCharge } from "@/server/ai/usage-charge";

export const dynamic = "force-dynamic";

/**
 * Lo que el cliente ve de su consumo de IA y voz: UNA cifra, lo que se le sumará a su próxima mensualidad (pesos, IVA
 * incluido). Nada de tokens, proveedores ni multiplicadores. Lo ve el propietario/administrador también con la cuenta bloqueada (se muestra en «Mi plan», que es lo único que queda abierto). Cuando a su cuenta no se le cobra consumo, `billable` es false.
 */
export const GET = withManager(async (session) => {
  const c = await getUsageCharge(session.organizationId);
  return Response.json({
    billable: c.billable,
    since: c.from,
    totalCents: withIvaCents(c.subtotalMxnCents),
    currency: "MXN",
  });
}, { allowLocked: true });
