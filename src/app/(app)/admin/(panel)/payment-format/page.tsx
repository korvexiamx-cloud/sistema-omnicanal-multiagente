import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { getEnv } from "@/lib/env";
import { stripeConfig } from "@/server/admin/stripe-config";
import { listOperatorPlans } from "@/server/admin/operator-plans";
import { DisconnectStripe, EnabledPlansForm, StripeKeyForm, WebhookForm } from "@/components/admin-panel/plan-forms";
import { PageBody, Panel, Stat } from "@/components/admin-panel/ui";

import { requirePanelPage } from "@/server/admin/guard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Formato de pago" };

export default async function PaymentFormatPage() {
  await requirePanelPage(); // el layout no se re-ejecuta al navegar: cada página se protege sola
  const cfg = await stripeConfig();
  const plans = cfg.connected ? await listOperatorPlans() : [];
  const origin = getEnv().APP_BASE_URL.replace(/\/+$/, "");
  const ready = cfg.connected && cfg.webhookReady && cfg.planIds.length > 0;
  return (
    <PageBody>
      <div className="grid max-w-xs gap-3">
        <Stat label="Pago en línea" value={ready ? "Activo para clientes" : "Sin configurar"} sub={ready ? undefined : "Faltan pasos: conectar Stripe, el webhook y los planes."} tone={ready ? undefined : "warn"} />
      </div>

      <Panel title="1 · Conectar Stripe" open={!cfg.connected} meta={cfg.connected ? <Badge variant="success">Conectado</Badge> : undefined}>
        {cfg.connected ? (
          <p className="text-sm">
            <Badge variant={cfg.mode === "live" ? "success" : "warning"}>{cfg.mode === "live" ? "Producción" : "Modo de prueba"}</Badge>{" "}
            Llave guardada cifrada: <span className="font-mono">{cfg.keyHint}</span>
          </p>
        ) : (
          <p className="text-sm text-text-2">
            En Stripe → Desarrolladores → Claves de API, copia la <strong>llave secreta</strong>. Empieza con una cuenta de prueba (<span className="font-mono">sk_test_</span>) y cámbiala a producción cuando todo funcione. Se guarda cifrada y nunca se muestra completa.
          </p>
        )}
        <StripeKeyForm connected={cfg.connected} />
        {cfg.connected && <DisconnectStripe />}
      </Panel>

      {cfg.connected && (
        <Panel title="2 · Webhook (actualiza el plan automáticamente)" open={!cfg.webhookReady} meta={cfg.webhookReady ? <Badge variant="success">Listo</Badge> : undefined}>
          <p className="text-sm text-text-2">En Stripe → Desarrolladores → Webhooks → Agregar endpoint. URL: <code className="font-mono">{origin}/api/stripe/webhook</code></p>
          <p className="text-sm text-text-2">
            Eventos a escuchar: <span className="font-mono">checkout.session.completed</span>, <span className="font-mono">checkout.session.async_payment_succeeded</span>, <span className="font-mono">invoice.paid</span> e <span className="font-mono">invoice.created</span> (este último suma el consumo de IA y voz a cada renovación). Después copia el «Secreto de firma» (<span className="font-mono">whsec_…</span>) aquí:
          </p>
          {cfg.webhookReady && <Badge variant="success">Secreto guardado</Badge>}
          <WebhookForm ready={cfg.webhookReady} />
        </Panel>
      )}

      {cfg.connected && (
        <Panel title="3 · Planes que verán tus clientes" open={cfg.webhookReady && cfg.planIds.length === 0} meta={cfg.planIds.length ? <span>{cfg.planIds.length} habilitado{cfg.planIds.length === 1 ? "" : "s"}</span> : undefined}>
          {plans.length ? <EnabledPlansForm plans={plans} enabled={cfg.planIds} /> : <p className="text-sm text-text-2">Aún no tienes planes. Créalos en Clientes → Planes.</p>}
        </Panel>
      )}
    </PageBody>
  );
}
