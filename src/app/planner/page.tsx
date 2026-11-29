import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { PlannerClient } from "@/components/studio/PlannerClient";

export default async function PlannerPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <PlannerClient />
    </AppShell>
  );
}
