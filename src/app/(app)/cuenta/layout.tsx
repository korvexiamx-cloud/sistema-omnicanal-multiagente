import { RoutedPageShell } from "@/components/routed-page-shell";

// Las banderas y los canales se leen en cada petición (como en el layout de Ajustes).
export const dynamic = "force-dynamic";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <RoutedPageShell>{children}</RoutedPageShell>;
}
