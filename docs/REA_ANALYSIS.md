# Forensic Reference Platform Analysis (REA)

**Target Investigated:** `https://www.studyfetch.com/platform`  
**Investigation Tool:** Reverse Engineer Anything (`rea` MCP server)  
**Environment:** Chromium `158.0.8127.37` (headless launch mode, Windows)  
**Date:** 2026-11-29  

---

## 1. Skills & Governance Inventory (Phase 1 Start)

| Requested Skill / Capability | Availability | Status / Action Taken |
| :--- | :--- | :--- |
| **Gravitas (Deep Planning)** | Not installed locally or in marketplace catalog | Unavailable; substituted with **EGM (`egm-review-loop`, `egm-design`, `egm-zoom-out`, `egm-implementation-readiness`)** while enforcing all six Gravitas governance invariants directly. |
| **Reverse Engineer Anything (`rea`)** | Installed (`rea` MCP server) | **Activated** (`guided_workflows`, `search_guidance`, `read_guidance_section`, `capture_browser_scenario`, `record_unknown`). |
| **`@brainstorming` / `@writing-plans`** | Installed (`superpowers/brainstorming`, `superpowers/writing-plans`) | **Activated**; adapted to autonomous single-instruction execution (no blocking routine human checkpoints). |
| **`@ui-ux-pro-max-skill`** | Not installed locally or in marketplace catalog | Unavailable; substituted with installed **`frontend-design`**, **`modern-web-guidance`**, **`react-best-practices`**, **`shadcn-best-practices`**, and **`a11y-debugging`**. |
| **`@pdf` / `@pptx` / `@docx`** | Installed (`openai-primary-runtime/pdf`, `presentations`, `documents`) | **Activated** (`pdf` and `presentations` reviewed for layout, extraction, and fidelity rules). |
| **`@test-driven-development` / `@systematic-debugging`** | Installed (`superpowers`) | **Activated** for test-first verification and root-cause debugging. |
| **Browser / Security Auditing** | Installed (`chrome-devtools`, `client-side-security`, `verification`, `rea`) | **Activated**; supplemented with local Playwright E2E runner for automated desktop & mobile verification. |

---

## 2. Strictly Classified Investigation Findings

### A. OBSERVED FACTS (Directly Verified via REA)

1. **Access Control / Bot Challenge Gate on Reference URL**  
   - **Evidence ID:** `ev_8207872e2b154ba438f87312fedf4156b2195aa3423cfc11ac9fb3e2198b1311` (summary view `ev_305c1ff4e7db6139144a4e9c1f89595a6b80f70b3ac45f1a807c31825e997bbe`).  
   - **Action Executed by REA:** `capture_browser_scenario` navigated to `https://www.studyfetch.com/platform` (`step_index: 0`, `goto_start`, `19206 ms`) and waited `2500 ms` (`step_index: 1`, `settle-load`).  
   - **Verified Accessibility Tree Output (`1286 bytes`):**
     - `heading "www.studyfetch.com" [level=1]`
     - `heading "Performing security verification" [level=2]`
     - `paragraph`: *"This website uses a security service to protect against malicious bots. This page is displayed while the website verifies you are not a bot."*
     - Footer Ray ID: `a61fc28c09d06e60` (`Cloudflare` security verification page).  
   - **Compliance Decision:** Per anti-bot, robots, and access-control rules, automated probing of `studyfetch.com` stopped immediately after observing the Cloudflare verification page. No challenge bypass, wait-out retry, alternate/cached URL fetching, or credentialed probing was attempted.

2. **Tracked Residual Unknown in REA**  
   - **Unknown ID:** `unk_984d7f77bd5313b40a5170916dc76ba071e81c8d8bdfa4c0651ee32537af22b8` (status: `open`, severity: `medium`, domain: `web-target-access`).  
   - Captures the unverified public marketing layout, navigation hierarchy, and interactive product surfaces behind the Cloudflare gate.

---

### B. INFERENCES & PRODUCT PATTERN SYNTHESIS (Derived from Domain Architecture & Prompt Specification, NOT Claimed as Observed StudyFetch UI)

Because direct DOM/visual capture of StudyFetch's inner pages was blocked by Cloudflare anti-bot protection, all architectural and UX patterns below are **explicit product-design inferences** grounded in the Master Build Directive and modern educational SaaS engineering standards—never presented as verified StudyFetch internals:

1. **Workspace & Information Architecture Pattern:**
   - Top-level separation between **Public Marketing / Auth Entry** (`/`, `/login`, `/signup`, `/reset-password`) and an **Authenticated App Shell** (`/dashboard`, `/courses/[id]`, `/study-sets/[id]`, `/tutor`, `/flashcards`, `/quizzes`, `/grader`, `/roleplay`, `/arcade`, `/audio`, `/explainer`, `/mini-apps`, `/planner`, `/settings`).
   - Collapsible left workspace sidebar (Courses -> Folders -> Study Sets, Recent, Favorites, Trash, Quick "+ New Study Set" / "Upload Source" action) collapsing into a responsive drawer/bottom navigation bar on mobile viewports (`< 768px`).

2. **Study Set & Multi-Modal Studio Pattern:**
   - A **Study Set** acts as the canonical knowledge unit binding uploaded/ingested **Sources** (PDF, DOCX, PPTX, audio/video, web articles, YouTube transcripts, images) to derived **Learning Artifacts** (Structured Notes, Citations, Knowledge Graph concepts, Flashcard Decks, Practice Quizzes, Audio Recaps, Visual Explainers, Mini-Apps).
   - **Split-View Grounding Pattern:** Keeping the AI output (Notes, Tutor chat, Quiz explanation) alongside an interactive Source Drawer/Split Pane so clicking `[src:page-12]` jumps straight to page 12 or timestamp `04:15` of the original material.

3. **Desktop & Mobile Ergonomics:**
   - Desktop (`>= 1024px`): 2–3 pane studio layout (left queue/navigation, center learning artifact/canvas, collapsible right AI Tutor/citation drawer).
   - Mobile (`390px`): single-focus viewport with sticky segmented mode tabs (`Sources | Notes | Tutor | Cards | Practice`) and bottom-sheet drawers for source previews and AI assistance.

4. **Empty, Loading, and Error States:**
   - Every studio route provides explicit skeleton states during ingestion/generation, clear actionable empty states with sample study-set seeding or drag-and-drop upload triggers, and non-apologetic, actionable error banners with retry controls.

---

### C. UNKNOWNS / SERVER-SIDE BOUNDARIES

The following aspects of `https://www.studyfetch.com/platform` remain **unverified / unknown** due to Cloudflare verification and server-side boundaries:

| Checklist Area | Verification Status | Reason |
| :--- | :--- | :--- |
| Public navigation, visual density, typography, spacing tokens on `studyfetch.com` | **Unknown (Gated)** | Blocked by Cloudflare verification (`ev_8207872e...`). Replaced by LearnForge AI's original design system. |
| Exact onboarding, study set creation modal, and mobile breakpoint behavior of `studyfetch.com` | **Unknown (Gated)** | Blocked by Cloudflare verification; cannot inspect live DOM/CSS without human verification in a visible browser. |
| Proprietary AI prompts, model routing, chunking heuristics, TTS voices, and RAG thresholds | **Server-Side Boundary** | Never publicly observable from client surfaces; engineered independently in `src/lib/ai/` and `src/lib/ingestion/`. |
| Authenticated billing tiers, LMS sync pipelines, and rate limits | **Auth / Server-Side Boundary** | Requires authenticated paid session; excluded by access-control policy. |

---

## 3. Original Differentiation Strategy for LearnForge AI

Rather than cloning any third-party branding or layout, LearnForge AI establishes an **original academic studio identity** and fixes common limitations found in AI study wrappers:
1. **Zero Arbitrary 40-Page Cap:** Chunked, resumable, page-indexed ingestion pipeline designed for 500+ page textbooks.
2. **Citation-Locked Grounding:** Every retrieved source chunk carries a verifiable `citationId`, `documentId`, `pageNumber` / `timestampSec`, and verbatim supporting excerpt; fabricated or dangling citation IDs are rejected post-generation.
3. **True FSRS Scheduling (`ts-fsrs`):** Real stability, difficulty, and retrievability math persisted per card and logged per review event—no fake mastery bars.
4. **Transparent Exam Readiness:** Derived strictly from weighted FSRS retrievability, timed quiz accuracy, syllabus coverage, and topic mastery formulas displayed directly to the learner.
5. **Strict Sandboxed Mini-Apps & Multi-Provider AI Gateway:** User-owned BYOK model routing encrypted server-side, prompt-injection delimiters around untrusted document text, and isolated `iframe` sandboxing.
