# LearnForge AI — System Architecture

**Product:** LearnForge AI  
**Architecture Classification:** Modular Next.js App Router Full-Stack SaaS + Asynchronous Ingestion & Hybrid RAG Engine  
**Date:** 2026-11-29  

---

## 1. Architectural Principles

1. **Vertical-Slice Modularity:** Clean domain boundaries across Auth/Workspace (`auth`, `workspace`), Document Ingestion (`ingestion`), Retrieval & Citations (`rag`), AI Gateway (`ai`), Spaced Repetition (`fsrs`), Assessment & Grading (`assessment`), and Advanced Studios (`studios`).
2. **Database-First Persistence:** Every meaningful user entity (users, profiles, workspaces, courses, folders, study sets, documents, pages, figures, chunks, embeddings, ingestion jobs, notes, tutor sessions/messages, decks, cards, review events, FSRS state, quizzes, questions, exam attempts, rubrics, assignments, roleplay sessions, learning activities, study plans, calendar events, achievements, mini-apps, audio recaps, settings) persists in PostgreSQL via Drizzle ORM with strict foreign keys, ownership checks, and migrations.
- **Backend & Persistence Architecture:**
  - **Environment-Parity Storage & DB Drivers:**
    - **Production / Staging:** Managed PostgreSQL (`DATABASE_URL`, supporting Neon and standard `pg.Pool` for interactive transactions) + S3/Vercel Blob object storage (`BLOB_READ_WRITE_TOKEN` or `S3_*`). Fails fast if `VERCEL=1` and `DATABASE_URL` is missing unless `ALLOW_EPHEMERAL_DEMO_STORAGE=true` is explicitly set.
    - **Local Dev / CI Fallback (when external credentials are absent):** In-process PostgreSQL via `@electric-sql/pglite` (cached on `globalThis` for HMR safety, programmatically applying `drizzle/` SQL migrations) paired with local disk object storage (`.data/storage/`).
  - **Resumable Chunked Ingestion (`<= 4 MB` payloads):** Client uploads stream through Vercel Blob client upload or `<= 3 MB` chunked parts (`/api/ingest/upload-chunk`), verified via magic bytes. Large 500+ page textbooks run through an idempotent resumable batch state machine (`ingestion_jobs.cursor_page`, `batch_size=25`) via `POST /api/ingest/[jobId]/step` so serverless functions never exceed payload or execution timeouts.
  - **Dual-Driver Hybrid Search (`embeddings` + BM25):** Stores variable-dimension embeddings (`doublePrecision[]` + `modelName` + `dimensions`) paired with tokenized BM25 terms and `study_set_id` scoping—guaranteeing identical migrations across PGlite and PostgreSQL without fixed-dimension `pgvector` lock-in when switching embedding providers (Upgrade 5.9).
4. **Honest AI Degradation:** Provider-independent gateway (`src/lib/ai/`) supporting OpenAI (`OPENAI_API_KEY` or user BYOK), Google Gemini, Anthropic, and local Ollama-compatible endpoints, plus a clearly badged **Demo Mode** adapter (`[Demo Mode]`) when external keys are unavailable or rate-limited.

---

## 2. Technology Stack & Trade-Off Decisions

| Layer | Chosen Technology | Rationale | Rejected Alternative & Why |
| :--- | :--- | :--- | :--- |
| **Framework** | Next.js 16 (App Router, TypeScript `strict: true`) | Unified RSC + Node.js API Route Handlers, Fluid Compute streaming (`ReadableStream`/SSE), PWA support, zero separate backend deployment drift. | Separate Express/FastAPI monorepo — rejected to prevent dual-deploy drift and simplify Vercel production deployment. |
| **Styling & UI** | Tailwind CSS v4 + accessible headless primitives + Framer Motion + Lucide icons | Crisp custom design tokens, full WCAG 2.2 AA keyboard/focus control, dark/light theme support, zero runtime CSS-in-JS penalty. | MUI / Emotion / Chakra — rejected due to bundle overhead and generic component aesthetics. |
| **Data & State** | TanStack Query v5 + Zustand (ephemeral panel/audio state) | Server-cache invalidation, optimistic review/study-set mutations, offline sync queue coordination. | Redux Toolkit — unnecessary boilerplate for query-driven SaaS state. |
| **Rich Rendering** | KaTeX (`katex`), React Flow (`@xyflow/react`), `@tanstack/react-virtual`, SVG/Canvas | Fast deterministic math, interactive knowledge graphs, smooth 500-page document virtualization, deterministic explainer animations without third-party video APIs. | External generative video APIs — rejected due to latency, cost, and non-deterministic failures. |
| **ORM & Migrations** | Drizzle ORM + `drizzle-kit` SQL migrations + `pg` / `@neondatabase/serverless` / `@electric-sql/pglite` | Type-safe SQL queries, build-time lazy initialization, SQL `tsvector` + hybrid ranking control, identical SQL migrations in local PGlite and production Postgres. | `@vercel/postgres` (deprecated/sunset); Prisma binary engine (heavier serverless cold-start and harder local PGlite parity). |
| **Document Parsing** | `unpdf` / `pdfjs-dist` (PDF), `jszip` + XML parser (PPTX/DOCX), `tesseract.js` / Vision API (OCR) | Pure JS/TS serverless-compatible extraction preserving per-page text, embedded images/figures, speaker notes, and slide numbers without arbitrary 40-page limits. | Python-only `PyMuPDF` microservice — rejected for Vercel runtime simplicity; can be added behind `IngestionAdapter` later if needed. |
| **Spaced Repetition** | `ts-fsrs` | Maintained, mathematically faithful FSRS-4.5/5 scheduler with stability, difficulty, retrievability, and interval forecasting. | Custom SM-2 approximation — rejected because spec mandates real FSRS parameters and forecasting. |
| **Testing** | Vitest (unit/integration/API) + Playwright (desktop & mobile E2E) + TypeScript + ESLint | Fast TS-native unit/API testing plus real browser persistence, auth isolation, and viewport verification. | Jest only — slower ESM/TS setup with Next.js 16 and React 19. |

---

## 3. High-Level System Diagram

```
+-----------------------------------------------------------------------------------+
|                            Client (Next.js App Router + PWA)                      |
|  Landing / Auth  |  Workspace Shell  |  Study Set Studio (Split Source + AI)     |
|  FSRS Flashcards |  Quiz/Exam Engine |  Tutor Me / Live Lecture / Roleplay        |
|  Assignment Grader | Arcade | Audio Studio | Visual Explainer | Sandboxed MiniApp |
|  Offline Layer: Service Worker (public/sw.js) + IndexedDB Sync Queue              |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS / JSON / SSE / Multipart Upload
                                          v
+-----------------------------------------------------------------------------------+
|                     Next.js Server API Layer (Node.js Runtime)                    |
|  Auth Session Middleware (HTTP-only signed cookie + Ownership Guard + CSRF)       |
|  /api/auth/* | /api/workspace/* | /api/study-sets/* | /api/ingest/* | /api/rag/*  |
|  /api/notes/* | /api/tutor/* | /api/flashcards/* | /api/quizzes/* | /api/grader/* |
|  /api/roleplay/* | /api/arcade/* | /api/audio/* | /api/explainer/* | /api/apps/*  |
|  /api/planner/* | /api/exports/* | /api/settings/* | /api/lms/* | /api/health     |
+--------+-----------------------------+---------------------------+----------------+
         |                             |                           |
         v                             v                           v
+------------------+      +-------------------------+     +-------------------------+
| PostgreSQL (DB)  |      | Object Storage Adapter  |     | AI Gateway Router       |
| Drizzle Schema:  |      | - Vercel Blob / S3      |     | - OpenAI / Gemini /     |
| 36 normalized    |      | - Local FS fallback     |     |   Anthropic / Local     |
| tables + indexes |      |   (.data/storage/)      |     | - AES-256-GCM BYOK      |
| + FTS + Vectors  |      | Raw PDFs, PPTX, Audio,  |     | - Prompt-Injection Wrap |
|                  |      | Extracted Figures       |     | - Demo Mode Adapter     |
+------------------+      +-------------------------+     +-------------------------+
```

---

## 4. Security Architecture

1. **Authentication, CSRF & Sessions:**
   - Passwords hashed with Node `crypto.scrypt` + per-user 16-byte random salt (`timingSafeEqual` verification).
   - Sessions persisted in `sessions` table (`token_hash` SHA-256 stored in DB, opaque HTTP-only `SameSite=Lax` cookie `lf_session` with `secure` determined dynamically from `x-forwarded-proto`/`https:` so localhost HTTP E2E works cleanly). Password reset revokes all active user sessions.
   - Origin/Referer CSRF verification on mutating routes (explicitly exempting cross-origin `/api/lms/lti/launch` which validates OIDC `state`/`nonce` + RS256 JWKS), plus sliding-window rate limiting on `/api/auth/*` and AI endpoints.
   - Password recovery generates single-use expiring tokens stored hashed in `password_reset_tokens` (preview token only returned when `NODE_ENV === 'development'` or explicit local test mode).
2. **Authorization & Ownership:**
   - Every tenant resource verifies `userId === session.userId` and excludes `deletedAt IS NOT NULL` items from normal workspace/RAG/search/metrics queries. Cross-user access returns `403`/`404`.
3. **Upload, Download & SSRF Hardening:**
   - Strict MIME + magic-byte validation (`%PDF-`, `PK\x03\x04` for DOCX/PPTX, image/audio headers), `<= 3 MB` chunked uploads up to 100 MB total, sanitized filenames. User-uploaded files served with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and isolated sandbox headers so SVG/HTML uploads cannot execute scripts on the main origin.
   - Web article ingestion uses `redirect: 'manual'` (up to 3 hops, re-validating every hop) and blocks all loopback (`127.0.0.0/8`, `::1`), RFC1918, CGNAT (`100.64.0.0/10`), link-local (`169.254.0.0/16`), and IPv6 reserved (`::/128`, `fc00::/7`, `fe80::/10`, `::ffff:0:0/96`) ranges with pinned IP validation and a 5 MB/10s cap. Server-side `localModelUrl` fetches are disabled on Vercel unless `ALLOW_LOCAL_MODEL_URL=true` is explicitly configured.
4. **Prompt Injection Defense, Sanitized Rendering & Citation Locking:**
   - Untrusted retrieved document text and assignment submissions are stripped of delimiter lookalikes and wrapped inside `<retrieved_source doc_id="..." page="...">` boundaries; outputs are Zod-validated and citation IDs verified against retrieved chunk IDs.
   - Markdown renders strictly without raw HTML injection; KaTeX runs with `trust: false`; Visual Explainers render declarative React/Canvas primitives without `dangerouslySetInnerHTML`.
5. **Mini-App Sandboxing & Host Headers:**
   - Mini-apps execute exclusively inside `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer">` with `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none';">`. Parent `message` listeners verify `event.source === iframeRef.current?.contentWindow` and Zod-validate payloads. Public `/mini-apps/share/[slug]` enforces `isPublic === true` and exposes zero parent study-set/user PII.
6. **Dedicated BYOK Key Management:**
   - Dedicated `BYOK_ENCRYPTION_KEY` (independent from `AUTH_SECRET`, failing closed in production when missing) encrypts user API keys and Canvas tokens with AES-256-GCM using random 12-byte IV, `authTag`, `keyVersion`, and `userId:provider` AAD binding. Never returned to clients or bundled in `NEXT_PUBLIC_*`.

---

## 5. Design System ("Scholar's Observatory")

- **Aesthetic Direction:** High-craft academic studio — crisp editorial clarity with warm paper surfaces in Light Mode and calm obsidian surfaces in Dark Mode, anchored by deliberate Indigo (`#4338CA` / `#6366F1`) primary actions, Emerald (`#059669`) mastery signals, and Amber (`#D97706`) due-review indicators.
- **Color Palette (Semantic Tokens):**
  - Light: Canvas `#F8FAFC`, Surface `#FFFFFF`, Elevated `#F1F5F9`, Ink `#0F172A`, Muted `#475569`, Border `#E2E8F0`, Accent `#4338CA`.
  - Dark: Canvas `#090D16`, Surface `#111827`, Elevated `#1E293B`, Ink `#F8FAFC`, Muted `#94A3B8`, Border `#1F2937`, Accent `#6366F1`.
- **Typography:** `Plus Jakarta Sans` (UI & headings), `Newsreader` (long-form notes/reading mode), `JetBrains Mono` (code, math, citation badges, timestamps). Line lengths constrained under `75ch` in reading surfaces.
- **Accessibility Target:** WCAG 2.2 AA contrast (`>= 4.5:1` body, `>= 3:1` large/UI), visible `focus-visible` ring, semantic landmarks, ARIA labels on icon buttons, full keyboard navigation for flashcards (`Space` flip, `1-4` FSRS rate), quizzes, and modals, and `prefers-reduced-motion` support.

---

## 6. Database Schema Summary (36 Tables)

All required domain entities modeled in `src/db/schema.ts` with Drizzle ORM:
`users`, `profiles`, `sessions`, `password_reset_tokens`, `workspaces`, `courses`, `folders`, `study_sets`, `documents`, `document_pages`, `extracted_figures`, `ingestion_jobs`, `document_chunks`, `embeddings`, `notes`, `tutor_sessions`, `tutor_messages`, `flashcard_decks`, `flashcards`, `review_events`, `fsrs_states`, `quizzes`, `questions`, `exam_attempts`, `rubrics`, `assignments`, `roleplay_sessions`, `learning_activities`, `study_plans`, `calendar_events`, `achievements`, `mini_apps`, `audio_recaps`, `user_settings`, `visual_explainers`, `knowledge_concepts`.
