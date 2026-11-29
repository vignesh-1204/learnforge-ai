# LearnForge AI

An original, full-stack, citation-locked AI learning platform engineered with **Next.js 16 App Router**, **React 19**, **TypeScript strict mode**, **Tailwind CSS v4**, **Drizzle ORM + PostgreSQL**, and **FSRS-6 spaced repetition**.

---

## Implemented Modules & Capabilities

| Module | Route / API | Highlights |
| :--- | :--- | :--- |
| **A. Authentication & Workspace** | `/signup`, `/login`, `/reset-password`, `/dashboard`, `/courses/[id]` | Scrypt salted passwords, HMAC-SHA256 `httpOnly` sessions, bulk token invalidation on reset, courses, folders, favorites, search, soft-delete trash & recovery |
| **B. Universal Document Ingestion** | `/api/ingest`, `/api/ingest/upload-chunk`, `/api/ingest/[jobId]`, `/api/documents/[id]` | PDF (`unpdf` + bounding-box figure detection), PPTX/DOCX (`jszip` XML parser), TXT/MD, images, audio/video, SSRF-hardened web articles, YouTube captions/fallback; chunked uploads (>3.5 MB) and resumable 25-page batches supporting 500+ page textbooks |
| **C. AI Notes & Split Source Viewer** | `/study-sets/[id]`, `/api/notes`, `/api/notes/export` | Executive / Standard / Comprehensive depth, citation badges (`[cit-...]`) jumping to exact pages/timestamps, inline text selection to Ask Nova or create flashcards, persistent highlights, offline IndexedDB cache, `.md` / Obsidian / print-ready `.pdf` exports |
| **D. Nova AI Tutor** | `/tutor`, `/study-sets/[id]`, `/api/tutor` | Socratic, Direct, Exam Coach, Guided, and Casual modes; branching, pinned messages, citation locking against retrieved RAG chunks, Web Speech & OpenAI TTS/STT support |
| **E. Tutor Me Interactive Slides** | `/study-sets/[id]`, `/api/tutor-me` | Multi-slide structured whiteboard blocks (headings, formulas, diagram steps, callouts) with real-time interruption (`clarify`, `analogy`, `question`) |
| **F. Live Lecture Studio** | `/lecture-studio`, `/api/lectures` | Microphone & optional browser tab audio capture, Whisper/manual transcript timeline, real-time structured bullets & key terms, mid-lecture Q&A, one-click finalization to summary + deck + quiz |
| **G. Flashcards & FSRS-6** | `/flashcards`, `/api/flashcards`, `/api/flashcards/export` | 3-pane review studio, Basic / Cloze / Image Occlusion (SVG masks) / Concept cards, `ts-fsrs` FSRS-6 scheduling, offline IndexedDB queue & sync, heatmap & 14-day forecast, SQLite `.apkg` / TSV / CSV exports |
| **H. Quizzes & Exam Simulators** | `/quizzes`, `/api/quizzes` | Practice, timed exam simulator with countdown, adaptive modes; MCQ / True-False / Short Answer / Fill-Blank; question flagging, gap analysis, verification moderation workflow (`ai_generated`, `pending_review`, `expert_verified`) |
| **I. AI Assignment & Lab Grader** | `/grader`, `/api/grader` | Weighted custom rubric builder, submission evaluation with non-dismissible formative AI-suggestion disclaimer, revision history with side-by-side version comparison |
| **J. Roleplay Lab** | `/roleplay`, `/api/roleplay` | Oral exam, clinical interview, job interview, support, and language immersion simulations with voice I/O and final rubric scoring |
| **K. Learning Arcade** | `/arcade`, `/api/arcade` | Playable Term Matching, True/False Sprint, 3-Life Survival Quiz, and Fill-in-the-Blank Speed Challenge linked to flashcards and XP |
| **L. Audio Recap Studio** | `/audio`, `/api/audio` | Single/two-host scripts, 3/10/20m targets, chapter filters, exam-cram/deep-intuition tones, `0.75x–2.5x` speed, timestamp Q&A, WAV/MP3 download & offline IndexedDB caching |
| **M. Visual Explainer Studio** | `/explainer`, `/api/explainer` | Multi-scene HTML5 Canvas 2D animated diagrams with timeline switching, voice narration, captions, and client-side `.webm` video export |
| **N. AI Mini-App Builder** | `/mini-apps`, `/mini-apps/share/[slug]`, `/api/apps` | Self-contained HTML/JS simulators isolated via `<iframe sandbox="allow-scripts">` + strict CSP (`default-src 'none'`, `connect-src 'none'`), editable source, public share gallery |
| **O. Study Planner & Insights** | `/planner`, `/api/planner` | Study plans, syllabus checklist toggles, study block rescheduling, weak concept alerts, achievements, XP/streaks, and transparent Exam Readiness formula |
| **Settings, Model Router & LMS** | `/settings`, `/api/settings`, `/api/lms` | Tri-state System/Light/Dark FOUC-free theme toggle, fast/reasoning/embedding routing, AES-256-GCM encrypted BYOK vault, LTI 1.3 & Canvas REST status/test connectors |

---

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. *(Optional)* Copy `.env.example` to `.env.local` and add PostgreSQL (`DATABASE_URL`) or AI keys.
   - When `DATABASE_URL` is omitted locally, LearnForge AI automatically runs in-process PostgreSQL via `@electric-sql/pglite` inside `.data/pglite/` using identical Drizzle migrations (`drizzle/0000_lonely_expediter.sql`).
   - When AI provider keys are omitted, the Model Router switches transparently to Demo Mode (`isDemo: true`) without fabricated metrics or false citations.
3. Run development server:
   ```bash
   npm run dev
   ```

## Verification Commands

```bash
npm run typecheck   # TypeScript strict check
npm run lint        # ESLint 9 + Next.js 16 + React Hooks v7
npm test            # Vitest unit + PGlite 505-page integration tests
npm run build       # Next.js production build
npm run test:e2e    # Playwright Desktop (1440x900) & Mobile (390x844) E2E suite
```

## Documentation

- [CONTRACT.md](./CONTRACT.md) — Scope and measurable acceptance criteria
- [docs/REA_ANALYSIS.md](./docs/REA_ANALYSIS.md) — Reference surface investigation record (observed vs. inferred vs. unknown)
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System architecture, security boundaries, and provider interfaces
- [docs/SCHEMA_SPEC.md](./docs/SCHEMA_SPEC.md) — Relational database schema specification
- [docs/IMPLEMENTATION_PLAN.md](./docs/IMPLEMENTATION_PLAN.md) — Phased implementation log
- [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) — Vercel & managed PostgreSQL deployment instructions
- [docs/KNOWN_LIMITATIONS.md](./docs/KNOWN_LIMITATIONS.md) — Explicitly disclosed assumptions and external boundaries
