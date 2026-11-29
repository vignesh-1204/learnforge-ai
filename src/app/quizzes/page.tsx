import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { QuizzesClient } from "@/components/studio/QuizzesClient";

export default async function QuizzesPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <QuizzesClient />
    </AppShell>
  );
}
