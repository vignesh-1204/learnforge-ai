import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { studySets } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import {
  extractHtmlArticleText,
  extractYoutubeVideoId,
  fetchYoutubeTranscriptPages,
  parsePlainOrMarkdown,
} from "@/lib/ingestion/parsers";
import {
  createDocumentAndJob,
  ingestPreparedPagesDirectly,
  processIngestionStep,
} from "@/lib/ingestion/pipeline";
import { validateUploadedFile } from "@/lib/ingestion/validation";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { safeFetchPublicText } from "@/lib/security/ssrf";
import { buildStorageKey, putObject } from "@/lib/storage";

const urlIngestSchema = z.object({
  studySetId: z.string().min(1),
  mode: z.enum(["web", "youtube", "text"]),
  url: z.string().url().optional(),
  title: z.string().max(160).optional(),
  textContent: z.string().max(2_000_000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    return await handleIngestPost(request);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Document ingestion failed" },
      { status: 500 }
    );
  }
}

async function handleIngestPost(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const rate = checkRateLimit(`ingest:${auth.user.id}`, 40, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Ingestion rate limit exceeded" }, { status: 429 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  const db = await getDb();

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData().catch(() => null);
    if (!formData) return NextResponse.json({ error: "Invalid multipart payload" }, { status: 400 });

    const studySetId = String(formData.get("studySetId") ?? "");
    const file = formData.get("file");
    if (!studySetId || !(file instanceof File)) {
      return NextResponse.json({ error: "Missing studySetId or file" }, { status: 400 });
    }

    const ownedSet = await db
      .select({ id: studySets.id })
      .from(studySets)
      .where(
        and(
          eq(studySets.id, studySetId),
          eq(studySets.userId, auth.user.id),
          isNull(studySets.deletedAt)
        )
      )
      .limit(1);
    if (ownedSet.length === 0) {
      return NextResponse.json({ error: "Study set not found" }, { status: 404 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = validateUploadedFile(file.name, file.type, buffer);
    if (!validation.valid || !validation.sourceType || !validation.normalizedMime) {
      return NextResponse.json(
        { error: validation.error ?? "File validation failed" },
        { status: 400 }
      );
    }

    const storageKey = buildStorageKey(auth.user.id, studySetId, file.name);
    await putObject(storageKey, buffer, validation.normalizedMime);

    const { documentId, jobId } = await createDocumentAndJob({
      userId: auth.user.id,
      studySetId,
      title: path.basename(file.name),
      sourceType: validation.sourceType,
      mimeType: validation.normalizedMime,
      storageKey,
      byteSize: buffer.byteLength,
    });

    const step = await processIngestionStep(jobId, auth.user.id);
    return NextResponse.json(
      { ok: true, documentId, jobId, ingestion: step },
      { status: 201 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = urlIngestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid ingestion request" }, { status: 400 });
  }

  const ownedSet = await db
    .select({ id: studySets.id })
    .from(studySets)
    .where(
      and(
        eq(studySets.id, parsed.data.studySetId),
        eq(studySets.userId, auth.user.id),
        isNull(studySets.deletedAt)
      )
    )
    .limit(1);
  if (ownedSet.length === 0) {
    return NextResponse.json({ error: "Study set not found" }, { status: 404 });
  }

  if (parsed.data.mode === "text") {
    const raw = parsed.data.textContent?.trim() ?? "";
    if (!raw) return NextResponse.json({ error: "Text content is empty" }, { status: 400 });
    const pages = await parsePlainOrMarkdown(Buffer.from(raw, "utf8"), false);
    const res = await ingestPreparedPagesDirectly({
      userId: auth.user.id,
      studySetId: parsed.data.studySetId,
      title: parsed.data.title?.trim() || "Pasted Study Material",
      sourceType: "txt",
      pages,
    });
    return NextResponse.json({ ok: true, ...res }, { status: 201 });
  }

  if (!parsed.data.url) {
    return NextResponse.json({ error: "URL required" }, { status: 400 });
  }

  if (parsed.data.mode === "youtube") {
    const videoId = extractYoutubeVideoId(parsed.data.url);
    if (!videoId) {
      return NextResponse.json({ error: "Invalid YouTube URL" }, { status: 400 });
    }
    const yt = await fetchYoutubeTranscriptPages(videoId);
    if (yt.pages.length === 0 && parsed.data.textContent?.trim()) {
      const manualPages = await parsePlainOrMarkdown(
        Buffer.from(parsed.data.textContent.trim(), "utf8"),
        false
      );
      const res = await ingestPreparedPagesDirectly({
        userId: auth.user.id,
        studySetId: parsed.data.studySetId,
        title: parsed.data.title?.trim() || yt.title,
        sourceType: "youtube",
        sourceUrl: parsed.data.url,
        pages: manualPages,
      });
      return NextResponse.json({ ok: true, ...res }, { status: 201 });
    }
    if (yt.pages.length === 0) {
      return NextResponse.json(
        {
          error: yt.fallbackNotice ?? "No transcript captions available for this video",
          requiresManualTranscript: true,
        },
        { status: 422 }
      );
    }
    const res = await ingestPreparedPagesDirectly({
      userId: auth.user.id,
      studySetId: parsed.data.studySetId,
      title: parsed.data.title?.trim() || yt.title,
      sourceType: "youtube",
      sourceUrl: parsed.data.url,
      pages: yt.pages,
    });
    return NextResponse.json({ ok: true, ...res }, { status: 201 });
  }

  // Web article ingestion with strict SSRF checks
  try {
    const fetched = await safeFetchPublicText(parsed.data.url);
    const extracted = extractHtmlArticleText(fetched.body, fetched.finalUrl);
    if (extracted.pages.length === 0) {
      return NextResponse.json(
        { error: "Fetched page contained no extractable readable text" },
        { status: 422 }
      );
    }
    const res = await ingestPreparedPagesDirectly({
      userId: auth.user.id,
      studySetId: parsed.data.studySetId,
      title: parsed.data.title?.trim() || extracted.title,
      sourceType: "web",
      sourceUrl: fetched.finalUrl,
      pages: extracted.pages,
    });
    return NextResponse.json({ ok: true, ...res }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch web article" },
      { status: 400 }
    );
  }
}
