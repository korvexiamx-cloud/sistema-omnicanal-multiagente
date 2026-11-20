import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { getPlatform } from "@/lib/platform-mode";
import { getTrialConfig } from "@/server/platform/trial-config";
import { listSignupRequests, type SignupRequestView } from "@/server/signup/service";
import { ApproveSignup, RejectSignup, TrialDaysForm } from "@/components/admin-panel/signup-forms";
import { Card2, Empty, PageBody, Panel, fmtDate } from "@/components/admin-panel/ui";

import { requirePanelPage } from "@/server/admin/guard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Solicitudes" };

const STATUS: Record<string, { label: string; variant: "warning" | "success" | "destructive" | "secondary" }> = {
  pending_verification: { label: "Sin verificar el correo", variant: "secondary" },
  pending: { label: "Por revisar", variant: "warning" },
  approved: { label: "Aprobada", variant: "success" },
  activated: { label: "Activada", variant: "success" },
  rejected: { label: "Rechazada", variant: "destructive" },
};

function Request({ r }: { r: SignupRequestView }) {
  const st = STATUS[r.status] ?? { label: r.status, variant: "secondary" as const };
  const reviewable = r.status === "pending" || r.status === "pending_verification";
  return (
    <Panel
      title={r.businessName}
      open={r.status === "pending"}
      meta={<><Badge variant={st.variant}>{st.label}</Badge>{r.riskFlags.length > 0 && <Badge variant="warning">{r.riskFlags.length} alerta{r.riskFlags.length === 1 ? "" : "s"}</Badge>}</>}
    >
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs font-semibold uppercase text-text-2">Contacto</dt><dd>{r.ownerName} · {r.email} · {r.phone}</dd></div>
        <div><dt className="text-xs font-semibold uppercase text-text-2">Giro / sitio</dt><dd>{r.businessKind}{r.website ? ` · ${r.website}` : " · sin sitio web"}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs font-semibold uppercase text-text-2">Qué hace</dt><dd className="whitespace-pre-wrap">{r.description}</dd></div>
        <div><dt className="text-xs font-semibold uppercase text-text-2">Recibida</dt><dd>{fmtDate(r.createdAt)} · correo {r.emailVerified ? "verificado" : "sin verificar"}</dd></div>
        {r.rejectionReason && <div><dt className="text-xs font-semibold uppercase text-text-2">Motivo del rechazo</dt><dd>{r.rejectionReason}</dd></div>}
      </dl>
      {r.riskFlags.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-warning-text">
          {r.riskFlags.map((f) => <li key={f}>{f}</li>)}
        </ul>
      )}
      {r.status === "approved" && <ApproveSignup id={r.id} label="Generar enlace nuevo" />}
      {reviewable && (
        <div className="flex flex-wrap items-start gap-3">
          <ApproveSignup id={r.id} label="Aprobar" />
          <RejectSignup id={r.id} />
        </div>
      )}
    </Panel>
  );
}

export default async function SignupsPage() {
  await requirePanelPage(); // el layout no se re-ejecuta al navegar: cada página se protege sola
  const [requests, trial] = await Promise.all([listSignupRequests(), getTrialConfig()]);
  const pending = requests.filter((r) => r.status === "pending" || r.status === "pending_verification");
  return (
    <PageBody>
      {!getPlatform().signup && (
        <p className="rounded-md bg-warning-tint p-3 text-sm text-warning-text">El alta autoservicio está apagada en esta instancia (PLATFORM_SIGNUP=off): no llegarán solicitudes nuevas.</p>
      )}
      <Card2 title="Prueba de las cuentas nuevas"><TrialDaysForm days={trial.days} /></Card2>
      <p className="text-sm text-text-2">
        Las alertas de riesgo avisan, no rechazan solas. <strong>Aprobar</strong> muestra <strong>una sola vez</strong> el enlace de activación (cópialo o mándalo por el medio que prefieras): la cuenta no existe hasta que la persona lo abre y elige su contraseña.
      </p>
      <h2 className="text-xs font-semibold uppercase text-text-2">Por revisar ({pending.length})</h2>
      {pending.length === 0 && <Empty>No hay solicitudes por revisar.</Empty>}
      {pending.map((r) => <Request key={r.id} r={r} />)}
      <h2 className="text-xs font-semibold uppercase text-text-2">Historial</h2>
      {requests.filter((r) => !pending.includes(r)).map((r) => <Request key={r.id} r={r} />)}
    </PageBody>
  );
}
