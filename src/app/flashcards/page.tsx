import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { FlashcardsClient } from "@/components/studio/FlashcardsClient";

export default async function FlashcardsPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <FlashcardsClient />
    </AppShell>
  );
}
