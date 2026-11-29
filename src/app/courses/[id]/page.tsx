import { requireServerUser } from "@/lib/auth/server-guard";
import { AppShell } from "@/components/layout/AppShell";
import { CourseClient } from "@/components/workspace/CourseClient";

export default async function CoursePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireServerUser();
  const { id } = await params;
  return (
    <AppShell userName={user.name} userEmail={user.email}>
      <CourseClient courseId={id} />
    </AppShell>
  );
}
