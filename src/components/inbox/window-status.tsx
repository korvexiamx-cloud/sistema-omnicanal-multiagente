"use client";

import { useEffect, useState } from "react";
import { adWindowLeft } from "@/components/inbox/ad-window-badge";
import { formatRemaining } from "@/components/inbox/helpers";

/** Canales con ventana de respuesta: Telegram y Correo no la tienen, así que ahí no hay reloj. */
const CHANNELS_WITH_WINDOW = new Set(["whatsapp", "instagram", "messenger"]);

/**
 * Leyenda «ventana abierta · quedan 20h 44m» del encabezado de la conversación.
 * El servidor manda cuánto falta al cargar; aquí el reloj corre solo (cada 30 s) hasta que se cierra.
 */
export function WindowStatus({
  conversationId,
  channel,
  windowOpen,
  remainingMs,
  adWindowUntil,
}: {
  conversationId: string;
  channel: string;
  windowOpen: boolean;
  remainingMs: number;
  adWindowUntil: string | null | undefined;
}) {
  const [now, setNow] = useState(() => Date.now());
  // Cuándo vence, calculado cuando llegan los datos (cambio de chat o mensaje nuevo del cliente).
  const [deadline, setDeadline] = useState(() => Date.now() + remainingMs);
  useEffect(() => {
    setDeadline(Date.now() + remainingMs);
    setNow(Date.now());
  }, [conversationId, remainingMs]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const left = deadline - now;
  const timed = CHANNELS_WITH_WINDOW.has(channel) && Number.isFinite(remainingMs);
  if (!windowOpen) return <>ventana cerrada</>;
  if (channel === "whatsapp" && adWindowLeft(adWindowUntil)) {
    return (
      <>
        ventana de anuncio · quedan {adWindowLeft(adWindowUntil)}
        {timed && left > 0 ? ` · texto libre ${formatRemaining(left)}` : ""}
      </>
    );
  }
  if (!timed) return <>ventana abierta</>;
  return <>ventana abierta{left > 0 ? ` · quedan ${formatRemaining(left)}` : ""}</>;
}
