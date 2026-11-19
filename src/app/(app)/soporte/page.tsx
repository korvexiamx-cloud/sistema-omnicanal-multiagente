import { notFound } from "next/navigation";
import { getPlatform } from "@/lib/platform-mode";
import { SupportChat } from "@/components/support/support-chat";

export const dynamic = "force-dynamic";

/** Chat «Soporte»: sin página de permisos, lo ve toda la gente del negocio. */
export default function SoportePage() {
  if (!getPlatform().support) notFound();
  return (
    <div className="h-full">
      <SupportChat />
    </div>
  );
}
