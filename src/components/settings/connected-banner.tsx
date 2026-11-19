import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Franja de estado de una conexión (WhatsApp, Telegram, IA, Pagos…): verde
 * "Conectado", o roja si hay que reconectar. Un solo componente para que todas
 * las pantallas de Ajustes se vean igual.
 */
export function ConnectedBanner({
  title,
  detail,
  status = "connected",
  reconnectMessage,
  action,
  children,
}: {
  title: React.ReactNode;
  detail?: React.ReactNode;
  status?: "connected" | "reconnect_required";
  /** Qué decir cuando `status` pide reconectar. */
  reconnectMessage?: React.ReactNode;
  /** Botón a la derecha, junto a la insignia de estado (p. ej. "Actualizar suscripción"). */
  action?: React.ReactNode;
  /** Contenido extra bajo la franja (p. ej. la URL de un webhook). */
  children?: React.ReactNode;
}) {
  const ok = status === "connected";
  const Icon = ok ? CheckCircle2 : AlertTriangle;
  return (
    <div
      className={cn(
        "rounded-lg border p-4",
        ok
          ? "border-success-soft bg-success-tint"
          : "border-destructive/40 bg-destructive/10"
      )}
    >
      <div className="flex items-center gap-3">
        <Icon className={cn("h-5 w-5 shrink-0", ok ? "text-success" : "text-destructive")} />
        <div className={cn("min-w-0 flex-1 text-sm", ok ? "text-success-text" : "text-destructive")}>
          <p className="font-medium">{title}</p>
          {detail && <p className="opacity-80">{detail}</p>}
          {!ok && reconnectMessage && <p className="mt-0.5 font-semibold">{reconnectMessage}</p>}
        </div>
        <Badge variant={ok ? "success" : "destructive"}>{ok ? "Conectado" : "Reconectar"}</Badge>
        {action}
      </div>
      {children && (
        <div className={cn("mt-3 border-t pt-3", ok ? "border-success-soft" : "border-destructive/30")}>
          {children}
        </div>
      )}
    </div>
  );
}
