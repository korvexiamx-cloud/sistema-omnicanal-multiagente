import { ProfileTabs } from "@/components/profile/profile-tabs";
import { getAuthSession } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";

export default async function ProfileLayout({ children }: { children: React.ReactNode }) {
  const authSession = await getAuthSession();
  const twoFactorMissing = !(authSession?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled;
  return (
    <div className="flex h-full flex-col">
      <ProfileTabs agenda={agendaEnabled()} twoFactorMissing={twoFactorMissing} />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
