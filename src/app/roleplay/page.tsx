import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { RoleplayClient } from "@/components/studio/RoleplayClient";

export default async function RoleplayPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <RoleplayClient />
    </AppShell>
  );
}
