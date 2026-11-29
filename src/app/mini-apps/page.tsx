import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { MiniAppsClient } from "@/components/studio/MiniAppsClient";

export default async function MiniAppsPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <MiniAppsClient />
    </AppShell>
  );
}
