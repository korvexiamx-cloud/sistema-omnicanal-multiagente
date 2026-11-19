import { ProfileClient } from "@/components/profile/profile-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  await requirePage("profile");
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <ProfileClient section="perfil" />
      </div>
    </div>
  );
}
