"use client";

import { useEffect, useRef, useState } from "react";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Label } from "@/components/ui/label";
import { SaveIndicator } from "@/components/use-autosave";
import type { AutosaveStatus } from "@/lib/autosave";

function patchOrgRaw(patch: {
  autoAssign?: boolean;
  assignMode?: string;
  bookingAssignMode?: string;
  assignFixedUserId?: string | null;
  firstVisitProfessionalIds?: string[] | null;
}): Promise<Response | null> {
  return fetch("/api/settings/team", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  }).catch(() => null);
}

export function AssignmentClient() {
  const [autoAssign, setAutoAssign] = useState(false);
  const [assignMode, setAssignMode] = useState("turnos");
  const [bookingAssignMode, setBookingAssignMode] = useState("menos_citas_dia");
  const [fixedUserId, setFixedUserId] = useState("");
  const [professionals, setProfessionals] = useState<{ id: string; name: string }[]>([]);
  const [firstVisitIds, setFirstVisitIds] = useState<string[]>([]);
  const [members, setMembers] = useState<{ userId: string; name: string }[]>([]);
  // Cada cambio se guarda al instante: el indicador dice si quedó («Guardado ✓») o falló.
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const lastPatch = useRef<Parameters<typeof patchOrgRaw>[0] | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/settings/team").catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as {
        autoAssign?: boolean;
        assignMode?: string;
        bookingAssignMode?: string;
        assignFixedUserId?: string | null;
        firstVisitProfessionalIds?: string[];
        professionals?: { id: string; name: string }[];
        members?: { userId: string; name: string }[];
      };
      setFixedUserId(data.assignFixedUserId ?? "");
      setMembers(data.members ?? []);
      setProfessionals(data.professionals ?? []);
      setFirstVisitIds(data.firstVisitProfessionalIds ?? []);
      setAutoAssign(data.autoAssign ?? false);
      setAssignMode(data.assignMode ?? "turnos");
      setBookingAssignMode(
        !data.bookingAssignMode || data.bookingAssignMode === "agente" ? "menos_citas_dia" : data.bookingAssignMode
      );
    })();
  }, []);

  async function patchOrg(patch: Parameters<typeof patchOrgRaw>[0]) {
    lastPatch.current = patch;
    setStatus("saving");
    const res = await patchOrgRaw(patch);
    setStatus(res?.ok ? "saved" : "error");
  }

  return (
    <div id="asignacion-automatica">
      <CollapsibleCard
        title="Reparto del equipo"
        description="Dos cosas distintas: quién atiende los chats nuevos y con quién se agenda una cita. Lo decide el sistema con la regla que elijas."
      >
        <SaveIndicator status={status} onRetry={() => lastPatch.current && void patchOrg(lastPatch.current)} />
        <div className="space-y-4 rounded-lg border p-4">
          <h4 className="text-sm font-semibold">1. Chats nuevos: ¿quién los atiende?</h4>
          <p className="text-xs text-muted-foreground">
            Cuando entra una conversación nueva, el sistema se la puede asignar a una persona del equipo para que
            sea la responsable de contestar. No tiene que ver con las citas. Las conversaciones que ya tienen
            responsable no se mueven; si una trae un equipo, solo entra gente de ese equipo.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border-strong"
              checked={autoAssign}
              onChange={(e) => {
                setAutoAssign(e.target.checked);
                void patchOrg({ autoAssign: e.target.checked });
              }}
            />
            Asignar cada chat nuevo a alguien del equipo
          </label>
          <div className="grid gap-1.5">
            <Label htmlFor="assign-mode">Cómo se reparten los chats</Label>
            <select
              id="assign-mode"
              className="h-9 w-full rounded-md border border-border-strong bg-background px-2 text-sm sm:max-w-md"
              value={assignMode}
              disabled={!autoAssign}
              onChange={(e) => {
                setAssignMode(e.target.value);
                void patchOrg({ assignMode: e.target.value });
              }}
            >
              <option value="turnos">Por turnos (uno tras otro)</option>
              <option value="menos_asignadas">Al que tenga menos conversaciones (últimos 7 días)</option>
              <option value="aleatorio">Al azar</option>
              <option value="con_cita">Al profesional que tenga la cita</option>
              <option value="fijo">Siempre a una misma persona</option>
            </select>
          </div>
          {assignMode === "fijo" && (
            <div className="grid gap-1.5">
              <Label htmlFor="assign-fixed">¿A quién?</Label>
              <select
                id="assign-fixed"
                className="h-9 w-full rounded-md border border-border-strong bg-background px-2 text-sm sm:max-w-md"
                value={fixedUserId}
                disabled={!autoAssign}
                onChange={(e) => {
                  setFixedUserId(e.target.value);
                  void patchOrg({ assignFixedUserId: e.target.value || null });
                }}
              >
                <option value="">Elige a una persona…</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
              {!fixedUserId && (
                <p className="text-xs text-warning-text">Sin elegir a nadie, los chats se reparten por turnos.</p>
              )}
            </div>
          )}
          {assignMode === "con_cita" && (
            <p className="text-xs text-muted-foreground">
              Mientras no haya cita, cada chat nuevo se reparte por turnos. En cuanto se agenda una cita, el chat pasa
              a quien la va a atender (aunque ya tuviera responsable), para que esa persona sea la que conteste.
            </p>
          )}
        </div>

        <div className="mt-4 space-y-4 rounded-lg border p-4">
          <h4 className="text-sm font-semibold">2. Citas: ¿con quién se agenda?</h4>
          <p className="text-xs text-muted-foreground">
            Cuando el cliente quiere cita y no pide a nadie en particular, el sistema escoge al profesional. Siempre
            es entre quienes están libres a esa hora y atienden ese servicio. Si el cliente pide a alguien, se respeta.
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor="booking-mode">Cómo se escoge al profesional</Label>
            <select
              id="booking-mode"
              className="h-9 w-full rounded-md border border-border-strong bg-background px-2 text-sm sm:max-w-md"
              value={bookingAssignMode}
              onChange={(e) => {
                setBookingAssignMode(e.target.value);
                void patchOrg({ bookingAssignMode: e.target.value });
              }}
            >
              <option value="menos_citas_dia">Al que tenga menos citas ese día</option>
              <option value="menos_citas_semana">Al que tenga menos citas en la semana (reparto parejo)</option>
              <option value="menos_tiempo_dia">Al que tenga menos horas ocupadas ese día (cuenta la duración)</option>
              <option value="cliente_habitual">A su profesional de siempre (si ya lo atendió y está libre)</option>
              <option value="turnos">Por turnos (quien lleva más tiempo sin cita)</option>
              <option value="orden">Por prioridad (el primero de la lista que esté libre)</option>
              <option value="aleatorio">Al azar entre los libres</option>
            </select>
          </div>
          {bookingAssignMode === "cliente_habitual" && (
            <p className="text-xs text-muted-foreground">
              Si el cliente ya fue atendido por alguien y esa persona está libre a la hora elegida, la cita queda con
              ella. Clientes nuevos, o si no está libre: la persona con menos citas ese día.
            </p>
          )}
        </div>

        {professionals.length > 1 && (
          <div className="mt-4 space-y-4 rounded-lg border p-4">
            <h4 className="text-sm font-semibold">3. Clientes nuevos: ¿quién los atiende primero?</h4>
            <p className="text-xs text-muted-foreground">
              Marca a las personas que atienden la primera visita: los clientes nuevos se reparten entre ellas, una y
              una. Si a un cliente lo recomendaron con alguien en particular y lo dice, se agenda con esa persona. Sin
              marcar a nadie, esta regla no se usa.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {professionals.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={firstVisitIds.includes(p.id)}
                    onChange={(e) => {
                      const next = e.target.checked ? [...firstVisitIds, p.id] : firstVisitIds.filter((x) => x !== p.id);
                      setFirstVisitIds(next);
                      void patchOrg({ firstVisitProfessionalIds: next });
                    }}
                  />
                  {p.name}
                </label>
              ))}
            </div>
            {firstVisitIds.length === 1 && (
              <p className="text-xs text-muted-foreground">
                Con una sola persona marcada, todos los clientes nuevos van con ella.
              </p>
            )}
          </div>
        )}
      </CollapsibleCard>
    </div>
  );
}
