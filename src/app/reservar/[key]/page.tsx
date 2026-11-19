import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicBookingClient } from "@/components/public-booking/public-booking-client";
import { agendaEnabled } from "@/server/agenda/flag";
import { getLinkByKey, publicOptions } from "@/server/agenda/public-booking";

export const dynamic = "force-dynamic";

// El enlace es secreto: que ningún buscador lo indexe.
export const metadata: Metadata = {
  title: "Agenda tu cita",
  robots: { index: false, follow: false },
};

/** Página pública (sin sesión) para que un cliente agende solo. La llave del enlace es el único secreto. */
export default async function PublicBookingPage({ params }: { params: Promise<{ key: string }> }) {
  if (!agendaEnabled()) notFound();
  const { key } = await params;
  const link = await getLinkByKey(key);
  if (!link) notFound();
  const options = await publicOptions(link);
  return (
    <main className="min-h-screen bg-subtle px-4 py-8 text-foreground">
      <PublicBookingClient linkKey={key} options={options} />
    </main>
  );
}
