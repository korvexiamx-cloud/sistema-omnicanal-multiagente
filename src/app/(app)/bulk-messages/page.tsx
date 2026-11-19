import { redirect } from "next/navigation";

// Esta pantalla vive ahora como pestaña de Comunicación (conserva los parámetros de la URL).
export default async function LegacyRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) qs.append(k, x);
  const q = qs.toString();
  redirect("/comunicacion/mensajeria-masiva" + (q ? `?${q}` : ""));
}
