import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { AudioRecapClient } from "@/components/studio/AudioRecapClient";

export default async function AudioPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <AudioRecapClient />
    </AppShell>
  );
}
