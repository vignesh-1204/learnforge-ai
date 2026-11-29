import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { GraderClient } from "@/components/studio/GraderClient";

export default async function GraderPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <GraderClient />
    </AppShell>
  );
}
