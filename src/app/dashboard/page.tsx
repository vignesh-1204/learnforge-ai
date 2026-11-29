import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { DashboardClient } from "@/components/workspace/DashboardClient";

export default async function DashboardPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <DashboardClient userName={user.name} />
    </AppShell>
  );
}
