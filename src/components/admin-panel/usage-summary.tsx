import type { ClientOrganization } from "@/server/admin/clients";
import type { ClientUsage } from "@/server/admin/usage-report";
import { Card2, usd } from "@/components/admin-panel/ui";

const mxn = (n: number, rate: number) => `≈ ${(n * rate).toLocaleString("es-MX", { style: "currency", currency: "MXN" })} MXN`;

function Row({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 py-1 text-sm">
      <dt className="text-text-2">{k}</dt>
      <dd><strong>{v}</strong>{sub && <span className="text-text-2"> {sub}</span>}</dd>
    </div>
  );
}

/** Consumo del mes de un cliente: API de IA, voz de Fish Audio y respuestas de WhatsApp. */
export function UsageSummary({ c, usage }: { c: ClientOrganization; usage: ClientUsage }) {
  const { ai, whatsapp } = usage;
  // Sin la pestaña Voz aprobada no hay voz que mostrar ni sumar.
  const voice = c.aiSettingsEnabled ? usage.voice : undefined;
  // Solo se cobra lo que cargó el operador (key de IA del operador o de Fish).
  const aiBilled = c.aiKeyMode === "operator";
  const voiceBilled = !!voice?.keyConfigured;
  const totalCost = ai.costUsd + (voice?.costUsd ?? 0);
  const totalProjected = ai.projectedCostUsd + (voice?.projectedCostUsd ?? 0);
  const totalBilled = (aiBilled ? ai.billedUsd : 0) + (voiceBilled && voice ? voice.billedUsd : 0);
  const totalBilledProjected = (aiBilled ? ai.projectedBilledUsd : 0) + (voiceBilled && voice ? voice.projectedBilledUsd : 0);
  const totalProfit = (aiBilled ? ai.profitUsd : 0) + (voiceBilled && voice ? voice.profitUsd : 0);
  return (
    <div className="space-y-4">
      <Card2 title="Total del mes · API de IA + voz">
        <dl>
          <Row k="Costo real" v={usd(totalCost)} sub={`${mxn(totalCost, ai.usdMxnRate)} · cierre estimado ${usd(totalProjected)}`} />
          <Row k="A cobrarle" v={usd(totalBilled)} sub={`${mxn(totalBilled, ai.usdMxnRate)} · cierre ${usd(totalBilledProjected)}`} />
          <Row k="Ganancia" v={usd(totalProfit)} sub={mxn(totalProfit, ai.usdMxnRate)} />
        </dl>
      </Card2>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card2 title="API de IA">
          <dl>
            <Row k="Costo real" v={usd(ai.costUsd)} sub={mxn(ai.costUsd, ai.usdMxnRate)} />
            <Row k="Llamadas" v={ai.calls.toLocaleString("es-MX")} sub={`· cierre estimado ${usd(ai.projectedCostUsd)}`} />
            {aiBilled && (
              <>
                <Row k={`A cobrarle (x${ai.multiplier})`} v={usd(ai.billedUsd)} sub={`${mxn(ai.billedUsd, ai.usdMxnRate)} · cierre ${usd(ai.projectedBilledUsd)}`} />
                <Row k="Ganancia" v={usd(ai.profitUsd)} sub={mxn(ai.profitUsd, ai.usdMxnRate)} />
              </>
            )}
          </dl>
          <p className="text-xs text-text-2">{aiBilled ? "Te lo debe a ti (costo con tarifas de lista, aproximado)." : "Lo paga él directo a su proveedor."} Pesos a ${ai.usdMxnRate} por dólar.</p>
        </Card2>
        {c.aiSettingsEnabled && voice && (
          <Card2 title="Voz · Fish Audio">
            <dl>
              <Row k="Costo real" v={usd(voice.costUsd)} sub={mxn(voice.costUsd, voice.usdMxnRate)} />
              <Row k="Respuestas con voz" v={voice.calls.toLocaleString("es-MX")} sub={`· ${voice.chars.toLocaleString("es-MX")} caracteres`} />
              {voice.keyConfigured && <Row k={`A cobrarle (x${voice.multiplier})`} v={usd(voice.billedUsd)} sub={mxn(voice.billedUsd, voice.usdMxnRate)} />}
            </dl>
            <p className="text-xs text-text-2">
              {voice.keyConfigured ? "Te lo debe a ti (la key de Fish es del operador). Va aparte de la API de IA." : "Sin key de Fish cargada por el operador: no hay cobro de voz."}
              {voice.unpricedCalls > 0 ? ` ${voice.unpricedCalls} respuesta(s) sin tarifa conocida no suman al costo.` : ""}
            </p>
          </Card2>
        )}
        <Card2 title="WhatsApp">
          {whatsapp ? (
            <>
              <dl>
                <Row k="Respuestas gratis usadas" v={`${whatsapp.used} de ${whatsapp.limit}`} />
                {whatsapp.overage > 0 && <Row k="Excedente" v={String(whatsapp.overage)} sub={whatsapp.estimatedCostUsd !== null ? `· ${usd(whatsapp.estimatedCostUsd)}` : undefined} />}
              </dl>
              <p className="text-xs text-text-2">Meta se lo cobra a él directo.</p>
            </>
          ) : (
            <p className="text-sm text-text-2">Sin datos.</p>
          )}
        </Card2>
      </div>
    </div>
  );
}
