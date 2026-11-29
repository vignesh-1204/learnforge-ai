import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { VisualExplainerClient } from "@/components/studio/VisualExplainerClient";

export default async function ExplainerPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <VisualExplainerClient />
    </AppShell>
  );
}
