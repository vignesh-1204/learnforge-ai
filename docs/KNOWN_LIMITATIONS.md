# LearnForge AI — Known Limitations & External Dependencies

**Last Updated:** 2026-12-01

---

## 1. Reference Research Boundary
- `https://www.studyfetch.com/platform` returned a Cloudflare anti-bot security verification challenge (`ev_8207872e2b154ba438f87312fedf4156b2195aa3423cfc11ac9fb3e2198b1311`, Ray ID `a61fc28c09d06e60`). Per access-control and anti-bot compliance rules, automated inspection ceased immediately; internal StudyFetch workflows remain recorded as REA Unknown `unk_984d7f77bd5313b40a5170916dc76ba071e81c8d8bdfa4c0651ee32537af22b8` in `docs/REA_ANALYSIS.md`. LearnForge AI is engineered as an original product from the complete Master Build Directive.

## 2. Skills Inventory Substitutions
- `Gravitas` and `@ui-ux-pro-max-skill` are not installed in this environment or catalog; replaced by the installed EGM Goldfish review subagents (`egm-design`, `egm-implementation-readiness`), `frontend-design`, `modern-web-guidance`, `react-best-practices`, and Playwright browser automation while strictly enforcing all six Gravitas invariants.

## 3. External Services & Deployment Authorization State
- `OPENAI_API_KEY`: Present in the host shell environment for local execution (never committed to git). Server environment keys for Anthropic (`ANTHROPIC_API_KEY`) and Gemini (`GEMINI_API_KEY`) are not configured locally; adapters and encrypted per-user BYOK storage in `/settings` are implemented and verified, with explicit Demo Mode fallback when a provider key is unavailable.
- **Vercel Hosting & Blob Storage (`learnforge-ai`)**: Deployed live at `https://learnforge-ai-chi.vercel.app` (`prj_TCcVNAEjgqZOTqP4wYw7YbcTi8DP`) with private Vercel Blob store `learnforge-blob` (`BLOB_READ_WRITE_TOKEN`) plus `AUTH_SECRET` and `BYOK_ENCRYPTION_KEY` configured.
- **Managed PostgreSQL (`DATABASE_URL`)**: Not yet provisioned via Vercel Marketplace (Neon/Supabase) or external Postgres URL. Currently running with `ALLOW_EPHEMERAL_DEMO_STORAGE=true` so PGlite executes in serverless `/tmp/learnforge-pglite` — this makes all routes boot and work publicly, but data in `/tmp` is ephemeral across cold starts/instances until `DATABASE_URL` is added to Vercel Project Settings. Server-side AI keys (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`) are unset in Vercel production, so AI generation uses Demo Mode unless users configure encrypted BYOK keys in `/settings` or server keys are added.
- **Live LMS Tenants (`Canvas` / `LTI 1.3`)**: Connector endpoints and LTI launch handlers are implemented (`src/lib/lms/connector.ts`, `src/app/api/lms/*`), and clearly marked `verifiedAgainstLiveTenant: false` because no institutional Canvas token or LTI platform JWKS credentials were supplied.
- **Scanned Image OCR (`Tesseract` / server Vision)**: Multimodal Vision OCR delegates cleanly to configured OpenAI/Gemini vision models when keys exist, with transparent metadata/caption extraction fallback (`ocrUsed`) when offline or unconfigured.
- **Malware Scanning Hook**: File validation enforces MIME allowlists, magic-byte inspection (`PDF`, `PNG`, `JPEG`, `WEBP`, `ZIP`/`DOCX`/`PPTX`, audio headers), and size caps (`100 MB`); no external ClamAV daemon is connected locally.
