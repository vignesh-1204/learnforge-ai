import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { miniApps } from "@/db/schema";
import { MiniAppFrame } from "@/components/studio/MiniAppFrame";
import { LearnForgeLogo } from "@/components/ui/Logo";

export default async function SharedMiniAppPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const db = await getDb();
  const rows = await db
    .select()
    .from(miniApps)
    .where(and(eq(miniApps.shareSlug, slug), eq(miniApps.isPublic, true)))
    .limit(1);

  const app = rows[0] ?? null;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <Link href="/">
            <LearnForgeLogo />
          </Link>
          <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
            Sandboxed Community Mini-App
          </span>
        </header>

        {app ? (
          <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <div>
              <h1 className="text-2xl font-bold text-[var(--text-ink)]">{app.title}</h1>
              {app.description && (
                <p className="mt-1 text-sm text-[var(--text-muted)]">{app.description}</p>
              )}
            </div>
            <MiniAppFrame title={app.title} htmlCode={app.htmlCode} />
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
            <h1 className="text-lg font-bold text-[var(--text-ink)]">Mini-App Not Available</h1>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              This shared mini-app link either does not exist or has been set back to private.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
