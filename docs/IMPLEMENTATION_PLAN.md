# LearnForge AI — Implementation Plan & Milestone Status

**Status:** All Core Engineering Milestones Complete, Verified Locally & Deployed Live to Vercel (`https://learnforge-ai-chi.vercel.app`)  
**Methodology:** Vertical-slice engineering with test-first critical-path coverage (`ts-fsrs`, auth/ownership, file validation, RAG citation locking, readiness scoring, sandbox CSP, `.apkg`/PDF exports) and full desktop + mobile Playwright E2E verification.

---

## Milestone Completion Status

### Milestone 1 — Foundation, Auth, Database, Ingestion & Citation-Locked RAG
- [x] Next.js 16 App Router, TypeScript strict mode, Tailwind CSS v4, Vitest, Playwright, Drizzle ORM, `ts-fsrs`, `katex`, `@xyflow/react`, `lucide-react`, `framer-motion`, `pdfjs-dist`, `unpdf`, `jszip`, `zod`, `pdf-lib`, `sql.js`, `@electric-sql/pglite`.
- [x] Read installed `node_modules/next/dist/docs/` (`proxy.md`, `scripts.md`, `metadata`, `viewport`).
- [x] Implemented `src/db/schema.ts` matching `docs/SCHEMA_SPEC.md` (37 tables), `src/db/index.ts` (lazy `pg.Pool` / `PGlite` parity + migration lock), and SQL migrations in `drizzle/0000_lonely_expediter.sql`.
- [x] Built Design System ("Scholar's Observatory"), FOUC-free viewport + `Script` theme toggle (`system`/`light`/`dark`), SVG branding, public landing page (`/`), and Auth pages (`/login`, `/signup`, `/reset-password`) with `scrypt` hashing, HTTP-only dynamic-`secure` cookies, Origin CSRF guard, sliding-window rate limiting, and session bulk revocation on reset.
- [x] Built Workspace dashboard & CRUD (`/dashboard`, `/courses/[id]`, `/study-sets/[id]`): Courses, Folders, Study Sets, Favorites, Recent Verified Activity, Global Search (`deletedAt IS NULL`), Trash & Recovery.
- [x] Built Storage abstraction (`@vercel/blob` / `.data/storage/` local parity), Security primitives (AES-256-GCM BYOK with user/provider AAD, strict SSRF validator), and Universal Ingestion pipeline (`<= 3 MB` chunked upload `/api/ingest/upload-chunk`, resumable 25-page batch `/api/ingest/[jobId]`, PDF figure bounding-box extraction, PPTX/DOCX/TXT/MD/Image/Audio/Web/YouTube, plus LTI 1.3 & Canvas REST connector stubs).
- [x] Hybrid Search & Citation-Locked RAG (`src/lib/rag/`) combining BM25 + dense vector RRF + Split-View Source Inspector.

### Milestone 2 — AI Gateway, Notes Engine, Nova AI Tutor, Tutor Me & Live Lecture Studio
- [x] Implemented independent AI Gateway (`src/lib/ai/router.ts`) with OpenAI, Gemini, Anthropic, Local Ollama adapters, encrypted BYOK storage, prompt-injection `<retrieved_sources>` boundaries, Zod structured validation, and explicit Demo Mode (`isDemo: true`).
- [x] Built AI Notes Engine (`/api/notes`, `/api/notes/export`, `StudySetStudioClient`): Executive / Standard / Comprehensive depth, KaTeX, comparison tables, callouts, persistent highlights, Ask Nova / Create Flashcard on selection, verified citation chips, and Markdown / Obsidian / PDF / Print export.
- [x] Built Nova AI Tutor (`/tutor`, `StudySetStudioClient`, `/api/tutor`): Socratic, Direct, Exam Coach, Guided, Casual modes; pinned answers, branching (`branchId`), reset, voice input & TTS output.
- [x] Built Interactive Tutor Me (`/api/tutor-me`, `StudySetStudioClient`): Multi-slide interactive whiteboard blocks, narration, clarify/analogy/question interruptions, slide progression.
- [x] Built Live Lecture Studio (`/lecture-studio`, `/api/lectures`): Microphone & browser tab audio capture flow, live chunk transcription/dictation, live structured bullets & key terms, mid-lecture Q&A, finalize to Study Set summary + flashcard deck + quiz.
- [x] Built Model Router & BYOK Settings (`/settings`, `/api/settings`).

### Milestone 3 — Flashcards (FSRS-6), Learning Analytics, Quizzes & Assignment Grader
- [x] Built `ts-fsrs` FSRS-6 scheduling engine (`src/lib/fsrs/scheduler.ts`) and unit tests.
- [x] Built Flashcards Studio (`/flashcards`, `/api/flashcards`, `/api/flashcards/export`): Basic / Cloze / Image Occlusion SVG mask editor / Concept cards, deck merge & card reorder, 3-pane studio with embedded Nova helper, yearly heatmap, 14-day workload forecast, real `.apkg` (WASM `sql.js`) / TSV / CSV exports.
- [x] Built Quizzes & Exam Simulators (`/quizzes`, `/api/quizzes`): MCQ, True/False, Short Answer, Fill-in-Blank, timed countdown, flagging, verification status workflow (`ai_generated` / `pending_review` / `expert_verified`), gap analysis.
- [x] Built Assignment Grader (`/grader`, `/api/grader`): Weighted rubric builder, essay/problem-set/lab evaluation, version resubmission + side-by-side diff view, non-dismissible formative disclaimer.

### Milestone 4 — Roleplay, Arcade, Audio Recaps, Visual Explainer, Mini-Apps, Knowledge Graph, Planner & PWA
- [x] Built Roleplay Simulator (`/roleplay`), Learning Arcade (`/arcade`), Audio Recap Studio (`/audio`), Visual Explainer Studio (`/explainer` Canvas 2D motion + `.webm` export), Mini-App Builder (`/mini-apps`, `/mini-apps/share/[slug]`, strict `<iframe sandbox="allow-scripts">` + CSP), Interactive Knowledge Graph (`@xyflow/react`), Study Planner & Insights (`/planner` with transparent Exam Readiness formula), and Offline-First PWA (`manifest.webmanifest`, `public/sw.js`, IndexedDB queue & offline notes/cards/audio cache).

### Milestone 5 — Quality Gates, Security Audit, GitHub Push & Cloud Deployment
- [x] Passed TypeScript strict check (`tsc --noEmit`), ESLint 9 (`eslint .`), Vitest unit & 505-page integration tests (`npm test`), production build (`npm run build`), and Playwright E2E across `desktop-chrome` (`1440×900`) and `mobile-chrome` (`390×844`) with zero console/server errors.
- [x] Hardened sandboxed Mini-App demo renderer from `innerHTML` to safe DOM `textContent` nodes.
- [x] Added `.github/workflows/ci.yml`, `README.md`, `docs/DEPLOYMENT.md`.
- [x] Push verified repository to GitHub (`https://github.com/vignesh-1204/learnforge-ai`).
- [x] Link Vercel project (`prj_TCcVNAEjgqZOTqP4wYw7YbcTi8DP`), provision private Vercel Blob store (`BLOB_READ_WRITE_TOKEN`), configure `AUTH_SECRET`, `BYOK_ENCRYPTION_KEY`, and `ALLOW_EPHEMERAL_DEMO_STORAGE=true`, deploy live to `https://learnforge-ai-chi.vercel.app`, and verify `/`, `/signup`, and `/api/health` (`200 OK`, zero errors).
- [ ] Attach managed external PostgreSQL (`DATABASE_URL` via Neon/Supabase) and optional server-side AI provider keys to replace ephemeral `/tmp` PGlite fallback (see `docs/KNOWN_LIMITATIONS.md`).
