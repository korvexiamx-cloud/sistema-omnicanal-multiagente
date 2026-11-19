import { AdminTabs } from "@/components/admin-panel/admin-tabs";
import { requirePanelPage } from "@/server/admin/guard";

// La puerta se evalúa en cada petición: apagar la capa de plataforma o quitar el súper-admin surte efecto de inmediato.
export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await requirePanelPage();
  return (
    <div className="flex h-full w-full flex-col">
      <AdminTabs />
      <div className="min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">{children}</div>
    </div>
  );
}
