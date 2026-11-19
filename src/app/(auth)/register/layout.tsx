import { redirect } from "next/navigation";
import { isPublicSignupAllowed } from "@/server/auth/registration";

export const dynamic = "force-dynamic";

/**
 * /register solo existe mientras el registro público esté abierto: en una
 * instancia nueva (sin organización) para crear al primer propietario, o con
 * ALLOW_SIGNUP=true. Con el registro cerrado la página ni se muestra.
 */
export default async function RegisterLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  if (!(await isPublicSignupAllowed())) redirect("/login");
  return children;
}
