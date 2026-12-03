import Link from "next/link";
import { LearnForgeLogo } from "@/components/ui/Logo";

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-12"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-sm sm:p-8">
        <div className="mb-5 flex justify-center">
          <Link href="/">
            <LearnForgeLogo />
          </Link>
        </div>
        <p className="font-mono-code text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
          404 · Not Found
        </p>
        <h1 className="mt-2 text-2xl font-bold text-[var(--text-ink)]">Page not found</h1>
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          The study set, course, or page you requested does not exist or you do not have access to
          it.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex min-h-10 items-center rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            Go to Dashboard
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-sm font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-elevated)]"
          >
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
