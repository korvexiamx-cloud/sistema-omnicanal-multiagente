import { redirect } from "next/navigation";

/**
 * Al abrir el CRM (ventana nueva o sesión recién iniciada) se aterriza SIEMPRE en el Dashboard. Quien no tiene acceso
 * al Dashboard cae en su primera página permitida (lo resuelve `requirePage` en `/dashboard`); sin sesión, el
 * layout de la app manda al login.
 */
export default function Home() {
  redirect("/dashboard");
}
