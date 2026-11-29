import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { TutorPageClient } from "@/components/studio/TutorPageClient";

export default async function TutorPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <TutorPageClient />
    </AppShell>
  );
}
