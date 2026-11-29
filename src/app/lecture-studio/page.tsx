import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { LectureStudioClient } from "@/components/studio/LectureStudioClient";

export default async function LectureStudioPage() {
  const user = await requireServerUser();
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <LectureStudioClient />
    </AppShell>
  );
}
