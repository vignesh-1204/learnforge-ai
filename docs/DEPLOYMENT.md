# LearnForge AI — Deployment & Infrastructure Guide

## Architecture Summary
LearnForge AI runs on **Next.js 16 App Router** (TypeScript strict mode, Tailwind CSS v4) with:
- **Database**: PostgreSQL via Drizzle ORM (`drizzle/0000_lonely_expediter.sql` applies identically to managed PostgreSQL such as Neon/Supabase via `DATABASE_URL` and locally via `@electric-sql/pglite` when `DATABASE_URL` is unset).
- **Object Storage**: `@vercel/blob` (private store via `BLOB_READ_WRITE_TOKEN`) or S3-compatible fallback (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), with local disk parity in `.data/storage/` during local development.
- **Large Ingestion Support**: Files exceeding Vercel's 4.5 MB request-body ceiling are sliced client-side into 2.8 MB chunks (`/api/ingest/upload-chunk`) and processed via resumable 25-page batches (`/api/ingest/[jobId]`, `vercel.json` `maxDuration: 300`).

---

## Required Production Environment Variables

Configure the following secrets in Vercel Project Settings (or equivalent container platform):

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `DATABASE_URL` | **Yes (Prod)** | PostgreSQL connection string (Neon / Supabase / RDS). |
| `AUTH_SECRET` | **Yes (Prod)** | 32+ byte random secret for HMAC-SHA256 session cookies and reset tokens. |
| `BYOK_ENCRYPTION_KEY` | **Yes (Prod)** | Independent 32+ byte secret for AES-256-GCM encryption of user BYOK keys. |
| `BLOB_READ_WRITE_TOKEN` | Recommended | Vercel Blob store token for uploaded PDFs, figures, and audio files. |
| `OPENAI_API_KEY` | Optional | Server-side default OpenAI key (users may also store per-user BYOK in `/settings`). |
| `GEMINI_API_KEY` | Optional | Server-side Google Gemini provider key. |
| `ANTHROPIC_API_KEY` | Optional | Server-side Anthropic Claude provider key. |
| `ALLOW_LOCAL_MODEL_URL` | Optional | Keep `false` on multi-tenant cloud; set `true` only for self-hosted Ollama access. |

Generate strong random keys locally:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Deployment Checklist

1. **Provision PostgreSQL** (e.g., Neon Postgres via Vercel Storage Marketplace) and copy `DATABASE_URL`.
2. **Apply Database Schema** cleanly:
   ```bash
   npx drizzle-kit migrate
   ```
   *(LearnForge AI's lazy database bootstrap also checks/runs idempotent Drizzle migrations automatically at cold start if not yet applied.)*
3. **Provision Private Blob Storage** (`BLOB_READ_WRITE_TOKEN`) via Vercel Blob.
4. **Link & Deploy on Vercel**:
   ```bash
   vercel link
   vercel env add DATABASE_URL production
   vercel env add AUTH_SECRET production
   vercel env add BYOK_ENCRYPTION_KEY production
   vercel env add BLOB_READ_WRITE_TOKEN production
   vercel deploy --prod
   ```
5. **Post-Deploy Live Smoke Test**:
   - Verify `GET https://<deployed-domain>/api/health` returns `200 OK` with `"database": "postgres"`.
   - Sign up a test learner, upload a document, generate citation-locked notes, and confirm persistence across reloads.
