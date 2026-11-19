import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LoyaltyCardView } from "@/components/loyalty/loyalty-card-view";
import { nextReward, pendingRewards } from "@/lib/loyalty";
import { getPublicCard } from "@/server/loyalty/service";

export const dynamic = "force-dynamic";

// El link es del cliente: que ningún buscador lo indexe.
export const metadata: Metadata = {
  title: "Tu tarjeta de cliente frecuente",
  robots: { index: false, follow: false },
};

/** Página pública (sin sesión) de la tarjeta de UN cliente: el token del link es el único secreto. */
export default async function PublicLoyaltyCardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getPublicCard(token);
  if (!data) notFound();

  const state = { stamps: data.stamps, redeemed: data.redeemed, cycles: data.cycles, stampDates: data.stampDates };
  const pending = pendingRewards(data.design, state);
  const next = nextReward(data.design, state);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-subtle p-4">
      <LoyaltyCardView design={data.design} card={state} orgName={data.orgName} holder={data.holder} />
      <div className="w-full max-w-md text-center text-sm">
        {pending.length > 0 ? (
          <p className="rounded-xl border bg-card p-3 font-semibold">
            🎁 Tienes {pending.length === 1 ? "un premio" : `${pending.length} premios`} por canjear:{" "}
            {pending.map((p) => p.label).join(", ")}. Muestra esta pantalla en caja.
          </p>
        ) : next ? (
          <p className="text-text-2">
            Te {next.missing === 1 ? "falta 1 sello" : `faltan ${next.missing} sellos`} para: {next.reward.label}
          </p>
        ) : null}
      </div>
    </main>
  );
}
