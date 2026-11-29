# LearnForge AI — Formal Scope & Acceptance Contract

**Contract Version:** 1.0.0  
**Governance:** Authoritative source of truth for module scope, invariants, persistence guarantees, and acceptance tests.  
**Rule:** No requirement in Modules A–O or Upgrades 5.1–5.9 may be silently dropped. Unachievable external dependencies (missing paid credentials or unauthenticated cloud services) must be classified accurately as `FUNCTIONAL WITH EXTERNAL DEPENDENCY` or `MOCKED` (with clear Demo Mode labeling), never fabricated.

---

## 1. Core Invariants

1. **Inspect Before Mutating:** Every phase validates codebase, schema, and dependencies before edits.
2. **Zero Decorative Controls:** Every visible button, link, tab, export, and setting executes a real handler with clear loading/error/empty feedback.
3. **Zero Fabricated Metrics or Citations:** Mastery scores, exam readiness, streaks, and heatmaps compute strictly from persisted DB records; RAG citations map strictly to verified `documentId` + `pageNumber`/`timestampSec` + `chunkId`.
4. **Honest Demo Labeling:** Whenever external AI/TTS/STT/LMS/Cloud services lack credentials, adapters emit explicit `[Demo Mode]` indicators and never impersonate live AI responses.
5. **Post-Mutation Validation:** All typechecks, lint, unit/integration tests, production build, and browser E2E suites run *after* the final code edit.

---

## 2. Module Acceptance Criteria (A–O)

### Module A — Authentication & Workspace
- **Routes:** `/`, `/login`, `/signup`, `/reset-password`, `/dashboard`, `/courses/[id]`, `/study-sets/[id]`, `/settings`
- **Acceptance Criteria:**
  - `A1`: Sign up creates hashed user (`scrypt`), profile, default workspace, and HTTP-only session cookie; duplicate email rejected cleanly (`409`).
  - `A2`: Login verifies password, sets session cookie, redirects to `/dashboard`; logout invalidates server session and clears cookie.
  - `A3`: Password reset creates expiring token and allows updating password with session invalidation.
  - `A4`: Workspace supports creating/renaming/archiving/soft-deleting (trash + recovery) Courses, Folders, and Study Sets; Favorites toggle persists across reloads; global search filters across sets, notes, and chunks; recent activity logs real mutations.
  - `A5`: Ownership isolation verified: User B cannot read, edit, or delete User A's study sets, documents, decks, or notes (`403`/`404`).

### Module B — Universal Document Ingestion
- **Routes / APIs:** `/study-sets/[id]` (Sources tab), `/api/ingest`, `/api/ingest/[jobId]`, `/api/lms/*`
- **Acceptance Criteria:**
  - `B1`: Supports file upload & parsing for PDF, PPTX, DOCX, TXT, Markdown, Images/Handwritten Notes, Audio, and Video; plus YouTube transcript ingestion and Web article URL ingestion (with SSRF guards).
  - `B2`: Enforces MIME + magic-byte validation and file-size bounds; rejects invalid/malformed uploads with `400`/`415`.
  - `B3`: Asynchronous chunked ingestion pipeline tracks `ingestion_jobs` (`pending`, `processing`, `completed`, `failed`, `progressPct`, `totalPages`, `processedPages`) without any arbitrary 40-page cap (verified with multi-chunk large PDF test fixture, e.g., 500+ logical pages).
  - `B4`: Extracts document pages (`document_pages`), embedded/page figures (`extracted_figures` with page + bounding-box metadata), OCR text where needed, chunk records (`document_chunks`), vector embeddings (`embeddings`), and BM25 search tokens.
  - `B5`: Extensible LMS interface (`LTI 1.3` launch/JWKS + `Canvas` sync adapter) implemented with config validation and honest status badge (`Not tested against live external LMS`).

### Module C — AI Notes Engine
- **Routes / APIs:** `/study-sets/[id]` (Notes tab), `/api/notes/*`
- **Acceptance Criteria:**
  - `C1`: Generates and persists `executive` (summary), `standard` (structured study notes), and `comprehensive` (deep guide) note formats.
  - `C2`: Renders Markdown with headings, tables, callouts, KaTeX math (`$...$`, `$$...$$`), syntax-styled code blocks, and inline highlight annotations persisted to DB.
  - `C3`: Supports inline selection actions ("Ask Nova about selection" and "Create flashcard from selection").
  - `C4`: Includes verifiable inline citation chips linking to exact source document + page/timestamp in the split-view source inspector.
  - `C5`: Exports valid Markdown, Obsidian Markdown, PDF, and print-friendly stylesheet view.

### Module D — Nova AI Tutor
- **Routes / APIs:** `/tutor`, `/study-sets/[id]` (Tutor drawer/tab), `/api/tutor/*`
- **Acceptance Criteria:**
  - `D1`: Supports 5 distinct pedagogical modes: `Socratic`, `Direct`, `Exam Coach`, `Guided Learning`, and `Casual`.
  - `D2`: Grounded strictly in active study set hybrid retrieval (BM25 + vector RRF); verified citations attached; explicitly states when source material does not cover a question rather than fabricating citations.
  - `D3`: Persists conversation history, pinned answers, chat branching (forking from any message), and session reset.
  - `D4`: Supports voice input (Web Speech API / audio upload transcription) and natural speech output (provider TTS or Web Speech API synthesis fallback).

### Module E — Interactive Tutor Me
- **Routes / APIs:** `/study-sets/[id]` (Tutor Me tab), `/api/tutor-me/*`
- **Acceptance Criteria:**
  - `E1`: Generates structured slide-by-slide lesson plans from the active study set with step progress tracking persisted in DB.
  - `E2`: Interactive Whiteboard panel renders concept diagrams/equations/step highlights synchronized with slide narration.
  - `E3`: Supports mid-lesson student interruptions, clarification prompts, and on-demand analogy generation grounded in source material.

### Module F — Live Lecture Studio
- **Routes / APIs:** `/lecture-studio`, `/api/lectures/*`
- **Acceptance Criteria:**
  - `F1`: Requests browser microphone permission explicitly (and supports optional tab/system audio capture via `getDisplayMedia` with audio feature detection and honest unsupported-browser message).
  - `F2`: Streams or chunks audio into live transcript segments, extracting structured live notes and key terms with timestamp sync (`segment.startSec`).
  - `F3`: Allows mid-lecture AI questions and generates post-lecture summaries, flashcards, and quiz items linked to the synced recording/transcript.

### Module G — Flashcards & Spaced Learning (FSRS)
- **Routes / APIs:** `/flashcards`, `/study-sets/[id]` (Flashcards tab), `/api/flashcards/*`
- **Acceptance Criteria:**
  - `G1`: Supports 4 card types: `basic` (Q&A), `cloze` (`{{c1::...}}` interactive reveal), `image_occlusion` (interactive bounding-box masks over uploaded/extracted figure images), and `concept_definition`.
  - `G2`: Deck operations: create, merge decks, reorder cards, export (Anki TSV/CSV/Obsidian/JSON).
  - `G3`: Real `ts-fsrs` scheduling (`Again=1`, `Hard=2`, `Good=3`, `Easy=4`) persisting `stability`, `difficulty`, `elapsedDays`, `scheduledDays`, `reps`, `lapses`, `state`, `due`, and `review_events`.
  - `G4`: 3-pane review studio (desktop): Left deck queue, Center active card, Right embedded AI Tutor; responsive stacked layout on mobile.
  - `G5`: Dashboard & analytics computed strictly from real DB records: Total, Studied, New, Due, Mastery %, yearly heatmap, study duration, ease/difficulty trends, rating history, and 14-day review forecast.

### Module H — Quizzes & Exam Simulators
- **Routes / APIs:** `/quizzes`, `/study-sets/[id]` (Quizzes tab), `/api/quizzes/*`
- **Acceptance Criteria:**
  - `H1`: Supports 4 question formats: `mcq`, `true_false`, `short_answer`, `fill_blank`.
  - `H2`: Supports adaptive difficulty adjustment, full exam countdown timer, per-section timers, question flagging, and post-submission explanations with source citations.
  - `H3`: Persists `exam_attempts`, computes score breakdown, detects weak-topic knowledge gaps, and updates `learning_activities`.
  - `H4`: Question bank enforces explicit `verificationStatus` (`ai_generated`, `pending_review`, `expert_verified`) and NEVER labels AI-generated items as `expert_verified` automatically.

### Module I — Assignment Grader
- **Routes / APIs:** `/grader`, `/api/grader/*`
- **Acceptance Criteria:**
  - `I1`: Full custom rubric builder (criteria, point weights, performance levels, edit/save).
  - `I2`: Supports submitting essays, problem sets, and lab reports; supports multi-version resubmissions and side-by-side version comparison.
  - `I3`: Generates criterion-level scores and inline annotation feedback; displays a prominent non-dismissible badge labeling output as *"AI-Suggested Evaluation — Not an Authoritative Institutional Grade"*.

### Module J — Roleplay Simulator
- **Routes / APIs:** `/roleplay`, `/api/roleplay/*`
- **Acceptance Criteria:**
  - `J1`: Interactive scenarios (Clinical Interview, Oral Exam, Job Interview, Customer Support, Language Immersion, plus custom persona).
  - `J2`: Configurable character role, difficulty, text + voice input/output, persisted turn history, end-of-session rubric feedback, and score persistence.

### Module K — Learning Arcade
- **Routes / APIs:** `/arcade`, `/api/arcade/*`
- **Acceptance Criteria:**
  - `K1`: 4 playable mini-games derived from study-set cards/terms: `Term Matching`, `True/False Sprint`, `Survival Quiz` (3 lives), and `Fill-in-the-Blank Speed Challenge`.
  - `K2`: Persists real score history, personal best records, XP awards, and Mastery integration in `learning_activities` & `achievements`.

### Module L — Audio Recap Studio
- **Routes / APIs:** `/audio`, `/api/audio/*`
- **Acceptance Criteria:**
  - `L1`: Generates single-host summaries and two-host conversational scripts with configurable duration (`3`, `10`, `20` min targets), chapter selection, tone (`exam_cram`, `deep_intuition`, `conversational`), and timestamped chapter markers.
  - `L2`: Player supports `0.75x–2.5x` playback speed, chapter jump, resume playback offset persisted to DB, downloadable audio/transcript, and timestamp-aware Q&A ("Ask about what was just said at 02:15").

### Module M — Visual Explainer Studio
- **Routes / APIs:** `/explainer`, `/api/explainer/*`
- **Acceptance Criteria:**
  - `M1`: Generates deterministic multi-scene animated Canvas/SVG concept explainers from study-set concepts (nodes, arrows, equations, step-by-step highlights) without external video API dependency.
  - `M2`: Supports play/pause, timeline scrubbing, synchronized captions, narration playback, and client-side WebM video export via `canvas.captureStream()` + `MediaRecorder` where browser-supported.

### Module N — Mini-App Builder
- **Routes / APIs:** `/mini-apps`, `/mini-apps/share/[slug]`, `/api/apps/*`
- **Acceptance Criteria:**
  - `N1`: Generates interactive source-grounded study micro-apps from user prompts + study set context.
  - `N2`: Live preview runs inside a strictly sandboxed `<iframe sandbox="allow-scripts">` with restrictive CSP (`default-src 'none'`), no `allow-same-origin`, and validated `postMessage` resize/state bridge.
  - `N3`: Supports Save, Edit code/prompt, Share toggle, Search, and Gallery browsing.

### Module O — Study Planner & Insights
- **Routes / APIs:** `/planner`, `/api/planner/*`
- **Acceptance Criteria:**
  - `O1`: Manages exam dates, assignment deadlines, and syllabus topics with completion status.
  - `O2`: AI Study Schedule generator builds daily learning blocks prioritized around deadlines and real weak topics, with reschedule persistence in `calendar_events`.
  - `O3`: Mastery analytics, weak-topic alerts, study streaks, achievements, and **Exam Readiness Score** transparently displaying exact contributing weights.

---

## 3. Mandatory Upgrades (5.1–5.9)

| ID | Upgrade | Verification Requirement |
| :--- | :--- | :--- |
| **5.1** | Large Textbook Intelligence (500+ pages) | Chunked ingestion tested at 500+ logical pages; extracted figures + bounding boxes + OCR + real progress & failure visibility. |
| **5.2** | Citation-Locked RAG | Every grounded answer cites `{ documentId, documentTitle, pageNumber/timestamp, excerpt, citationId }`; split-view source inspector navigates on click; unverified citations rejected. |
| **5.3** | FSRS (`ts-fsrs`) | Real parameters (`stability`, `difficulty`, `retrievability`, `due`) persisted; unit tests validate intervals across `Again`/`Hard`/`Good`/`Easy`. |
| **5.4** | Interactive Knowledge Graph | React Flow graph showing concepts, dependency edges, mastery states, and weak-topic badges; clicking a concept launches targeted notes/tutor/quiz actions. |
| **5.5** | Granular Audio Controls | 3/10/20-min modes, chapter filter, Exam-Cram vs Deep-Intuition tones, `0.75x–2.5x` speed, timestamp jump, persistent resume position. |
| **5.6** | Offline-First PWA | Web manifest, install prompt support, `public/sw.js` (never caching `/api/auth/*` or `/api/settings/*`), IndexedDB store cleared on logout, optimistic `version` `409` conflict handling for notes, idempotent `clientEventId` FSRS review sync. |
| **5.7** | Exam Readiness Formula | Transparent weighted formula: `Readiness = 0.40 * avgFsrsRetrievability + 0.30 * recentQuizAccuracy + 0.15 * syllabusCompletion + 0.15 * topicMastery`, displaying contributing counts and exact zero-fake-calibration disclaimer. |
| **5.8** | Universal Exports | Valid Anki `.apkg` (pure-JS WASM `sql.js` + `jszip`) and `.tsv`, CSV, Markdown, Obsidian Markdown (YAML frontmatter + wikilinks), pure-JS PDF (`pdf-lib`), and Print view. |
| **5.9** | Model Router & Encrypted BYOK | Configurable Fast model, Deep Reasoning model, Embedding model, Voice provider, Local model URL (`ALLOW_LOCAL_MODEL_URL`-gated in cloud), and BYOK keys encrypted server-side via dedicated `BYOK_ENCRYPTION_KEY` AES-256-GCM with AAD; never leaked to browser bundles. |

---

## 4. Verification Classification Taxonomy (Final Delivery Gate)

Every module in `docs/VERIFICATION_REPORT.md` and the final delivery report will be strictly tagged with one of:
- `VERIFIED`: Implemented and externally tested against live runtime/DB/browser.
- `FUNCTIONAL WITH EXTERNAL DEPENDENCY`: Implemented end-to-end; external integration requires missing provider credential/authorization.
- `PARTIAL`: Core workflow verified; specific sub-requirements remain open.
- `MOCKED`: Demonstration adapter only (clearly labeled).
- `NOT IMPLEMENTED`: No functional implementation.
