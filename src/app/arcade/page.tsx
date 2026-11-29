import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { ArcadeClient } from "@/components/studio/ArcadeClient";

export default async function ArcadePage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <ArcadeClient />
    </AppShell>
  );
}
