"use client";

import { useCallback, useEffect, useState } from "react";
import { CollapsibleSection } from "@/components/ui/collapsible-section";

/**
 * «Cuando el cliente paga»: al confirmarse el pago (o, si el negocio lo pide, al mandarle el link) la conversación
 * pasa a una persona y el agente deja de contestar. Lo decide el negocio con estas casillas; el modelo no interviene.
 */
export function PaymentHandoffCard() {
  const [on, setOn] = useState<boolean | null>(null);
  const [paid, setPaid] = useState(false);
  const [links, setLinks] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/agent/profile").catch(() => null);
    if (res?.ok) {
      const p = ((await res.json()) as {
        profile?: { handoffOnPaymentLink?: boolean; handoffOnPaymentPaid?: boolean; paymentLinksEnabled?: boolean };
      }).profile;
      setOn(Boolean(p?.handoffOnPaymentLink));
      setPaid(Boolean(p?.handoffOnPaymentPaid));
      setLinks(p?.paymentLinksEnabled === true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (on === null) return null;

  async function toggle(field: "handoffOnPaymentLink" | "handoffOnPaymentPaid" | "paymentLinksEnabled", next: boolean) {
    const set = field === "handoffOnPaymentLink" ? setOn : field === "paymentLinksEnabled" ? setLinks : setPaid;
    set(next);
    setMsg(null);
    const res = await fetch("/api/agent/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ [field]: next }),
    }).catch(() => null);
    if (!res?.ok) {
      set(!next);
      setMsg("No se pudo guardar");
    } else setMsg("Guardado");
  }

  return (
    <CollapsibleSection className="mt-8" title="Cuando el cliente paga">
      <label className="flex cursor-pointer items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5" checked={links} onChange={(e) => void toggle("paymentLinksEnabled", e.target.checked)} />
        <span>
          El agente puede mandar links de pago por el chat (viene apagado: enciéndelo solo si quieres cobrar por el chat; si tus clientes pagan dentro de su cuenta o por otro medio, déjalo apagado)
        </span>
      </label>
      <label className="flex cursor-pointer items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5" checked={paid} onChange={(e) => void toggle("handoffOnPaymentPaid", e.target.checked)} />
        <span>
          Cuando se confirme el pago, pasar la conversación a una persona del equipo
        </span>
      </label>
      <label className="flex cursor-pointer items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => void toggle("handoffOnPaymentLink", e.target.checked)} />
        <span>
          Ya desde que se le manda el link de pago
        </span>
      </label>
      {msg && (
        <p role="status" className="text-xs text-primary">
          {msg}
        </p>
      )}
    </CollapsibleSection>
  );
}
