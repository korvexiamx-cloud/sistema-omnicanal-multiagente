import { notFound } from "next/navigation";
import { getPlatform } from "@/lib/platform-mode";

export const dynamic = "force-dynamic";

/** Alta autoservicio: en una instancia dedicada (`PLATFORM_SIGNUP=off`) la pantalla de activación no existe. */
export default function ActivarLayout({ children }: { children: React.ReactNode }) {
  if (!getPlatform().signup) notFound();
  return children;
}
