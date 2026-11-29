import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { StudySetStudioClient } from "@/components/studio/StudySetStudioClient";

export default async function StudySetPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireServerUser();
  const { id } = await params;
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <StudySetStudioClient studySetId={id} />
    </AppShell>
  );
}
