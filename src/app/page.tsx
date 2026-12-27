import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  BookOpenCheck,
  BrainCircuit,
  FileSearch,
  Layers,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { LearnForgeLogo } from "@/components/ui/Logo";
import { getSessionUser } from "@/lib/auth/session";

const CAPABILITIES = [
  {
    icon: FileSearch,
    title: "500+ Page Textbook Ingestion",
    desc: "Resumable batch parsing for PDF, PPTX, DOCX, audio, video, YouTube, and web articles with bounding-box figure extraction and zero arbitrary page caps.",
  },
  {
    icon: BookOpenCheck,
    title: "Citation-Locked Notes & Nova Tutor",
    desc: "Hybrid BM25 + vector retrieval verifies every citation ID against actual source pages and timestamps. Click any citation to jump inside the split source viewer.",
  },
  {
    icon: Layers,
    title: "True FSRS Spaced Repetition",
    desc: "Built on ts-fsrs FSRS-6 scheduling with stability, difficulty, retrievability, image occlusion, cloze cards, and real Anki .apkg export.",
  },
  {
    icon: BrainCircuit,
    title: "Timed Exams, Grader & Knowledge Graph",
    desc: "Adaptive exam simulator, rubric-based draft grader with clear AI-suggestion labeling, and interactive concept dependency graphs.",
  },
  {
    icon: AudioLines,
    title: "Audio Recaps, Visual Explainers & Live Lecture",
    desc: "Two-host recaps with 0.75x–2.5x playback, deterministic animated Canvas concept scenes, and microphone/tab-audio lecture notes.",
  },
  {
    icon: Sparkles,
    title: "Sandboxed Mini-Apps & Offline PWA",
    desc: "Generate interactive simulations inside strict CSP-isolated iframes and review notes or flashcards offline with conflict-aware sync.",
  },
];

export default async function LandingPage() {
  const user = await getSessionUser();

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/">
            <LearnForgeLogo />
          </Link>
          <nav aria-label="Public Navigation" className="flex items-center gap-3">
            {user ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] transition-colors"
              >
                Open Workspace <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex min-h-10 items-center rounded-xl px-3.5 py-2 text-sm font-medium text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-ink)]"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] transition-colors"
                >
                  Start studying free
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1 text-xs font-medium text-[var(--text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                Citation-verified retrieval &middot; Open FSRS-6 &middot; Encrypted BYOK
              </div>
              <h1 className="text-4xl font-extrabold tracking-tight text-[var(--text-ink)] sm:text-5xl lg:leading-[1.12]">
                Turn heavy course materials into verified mastery.
              </h1>
              <p className="max-w-xl text-base leading-7 text-[var(--text-muted)] sm:text-lg">
                Upload 500-page textbooks, lecture recordings, slides, and web articles into one
                workspace. Every note, tutor answer, and exam explanation traces directly back to
                its exact source page or timestamp.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href={user ? "/dashboard" : "/signup"}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[var(--accent-hover)] transition-colors"
                >
                  {user ? "Go to Workspace" : "Create Free Workspace"}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-elevated)] transition-colors"
                >
                  Sign in to existing account
                </Link>
                <a
                  href="/demo.html"
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)] underline underline-offset-4"
                >
                  Try a sample lesson without signing in
                </a>
              </div>
            </div>

            {/* Interactive Product Architecture Specimen */}
            <div className="lg:col-span-5">
              <div className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                  <span className="font-mono-code text-xs font-semibold text-[var(--accent)]">
                    STUDY SET &middot; CITATION INSPECTOR
                  </span>
                  <span className="rounded-md bg-[var(--emerald-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--emerald)]">
                    Verified Source Lock
                  </span>
                </div>
                <div className="space-y-3 text-sm">
                  <div className="rounded-xl bg-[var(--bg-elevated)] p-3.5">
                    <p className="font-semibold text-[var(--text-ink)]">
                      How does NMDA receptor activation trigger LTP?
                    </p>
                    <p className="mt-1.5 leading-relaxed text-[var(--text-muted)]">
                      Postsynaptic depolarization relieves the Mg&#178;&#8314; block, permitting
                      Ca&#178;&#8314; influx that activates CaMKII signaling cascades{" "}
                      <span className="inline-block rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono-code text-xs font-semibold text-[var(--accent)]">
                        p. 488
                      </span>
                      .
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                      <div className="font-semibold text-[var(--text-ink)]">FSRS-6</div>
                      <div className="mt-0.5 text-[var(--text-muted)]">Real DSR state</div>
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                      <div className="font-semibold text-[var(--text-ink)]">BM25 + Vec</div>
                      <div className="mt-0.5 text-[var(--text-muted)]">RRF grounded</div>
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                      <div className="font-semibold text-[var(--text-ink)]">Anki .apkg</div>
                      <div className="mt-0.5 text-[var(--text-muted)]">SQLite export</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mb-10 max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight text-[var(--text-ink)] sm:text-3xl">
                Built as a unified study engineering suite
              </h2>
              <p className="mt-2 text-sm text-[var(--text-muted)] sm:text-base">
                Every workflow shares one persistent Postgres workspace—no disconnected tabs or
                ungrounded hallucinations.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <article
                    key={cap.title}
                    className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5"
                  >
                    <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-base font-bold text-[var(--text-ink)]">{cap.title}</h3>
                    <p className="mt-1.5 text-sm leading-6 text-[var(--text-muted)]">{cap.desc}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--border-subtle)] py-8 text-center text-xs text-[var(--text-muted)]">
        LearnForge AI &mdash; Original AI Learning Platform &middot; Transparent readiness metrics
        &amp; verifiable source citations.
      </footer>
    </div>
  );
}
