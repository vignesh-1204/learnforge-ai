import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  documentChunks,
  documentPages,
  documents,
  embeddings,
  extractedFigures,
  ingestionJobs,
  knowledgeConcepts,
} from "@/db/schema";
import { generateEmbeddingsBatch } from "@/lib/ai/embeddings";
import { loadUserModelRouterConfig } from "@/lib/ai/router";
import { buildTermFrequencies } from "@/lib/rag/bm25";
import { buildStorageKey, getObjectBuffer, putObject } from "@/lib/storage";
import {
  chunkPagesDeterministically,
  extractPdfPageRange,
  getPdfPageCount,
  parseDocxBuffer,
  parsePlainOrMarkdown,
  parsePptxBuffer,
  type ExtractedFigureCandidate,
  type ExtractedPage,
} from "./parsers";
import type { SupportedSourceType } from "./validation";

const DEFAULT_BATCH_SIZE = 25;

export async function createDocumentAndJob(params: {
  userId: string;
  studySetId: string;
  title: string;
  sourceType: SupportedSourceType;
  mimeType: string;
  storageKey: string;
  byteSize: number;
  sourceUrl?: string;
  totalPages?: number;
  metadata?: Record<string, unknown>;
}): Promise<{ documentId: string; jobId: string }> {
  const db = await getDb();
  const documentId = crypto.randomUUID();
  const jobId = crypto.randomUUID();

  await db.insert(documents).values({
    id: documentId,
    studySetId: params.studySetId,
    userId: params.userId,
    title: params.title,
    sourceType: params.sourceType,
    mimeType: params.mimeType,
    byteSize: params.byteSize,
    storageKey: params.storageKey,
    sourceUrl: params.sourceUrl ?? null,
    pageCount: params.totalPages ?? 0,
    status: "processing",
    metadataJson: params.metadata ?? {},
  });

  await db.insert(ingestionJobs).values({
    id: jobId,
    documentId,
    userId: params.userId,
    status: "pending",
    stage: "parse",
    cursorPage: 1,
    batchSize: DEFAULT_BATCH_SIZE,
    totalPages: params.totalPages ?? 0,
    processedPages: 0,
    progressPct: 0,
  });

  return { documentId, jobId };
}

async function persistPagesAndChunks(params: {
  userId: string;
  studySetId: string;
  documentId: string;
  pages: ExtractedPage[];
  figures: ExtractedFigureCandidate[];
  chunkOffset: number;
}): Promise<number> {
  const db = await getDb();
  const routerConfig = await loadUserModelRouterConfig(params.userId);

  if (params.pages.length > 0) {
    const pageRows = params.pages.map((page) => {
      const wordCount = page.textContent.trim()
        ? page.textContent.trim().split(/\s+/).length
        : 0;
      return {
        id: crypto.randomUUID(),
        documentId: params.documentId,
        pageNumber: page.pageNumber,
        label: page.label,
        textContent: page.textContent,
        ocrUsed: page.ocrUsed,
        startSec: page.startSec ?? null,
        endSec: page.endSec ?? null,
        wordCount,
      };
    });
    await db.insert(documentPages).values(pageRows).onConflictDoNothing();
  }

  if (params.figures.length > 0) {
    const figureRows = await Promise.all(
      params.figures.map(async (fig) => {
        let figStorageKey: string | null = null;
        if (fig.bytes && fig.bytes.byteLength > 0) {
          figStorageKey = buildStorageKey(
            params.userId,
            `figures-${params.documentId}`,
            `p${fig.pageNumber}-fig${fig.figureIndex}.png`
          );
          await putObject(figStorageKey, fig.bytes, fig.mimeType);
        }
        return {
          id: crypto.randomUUID(),
          documentId: params.documentId,
          pageNumber: fig.pageNumber,
          figureIndex: fig.figureIndex,
          caption: fig.caption,
          ocrDescription: fig.ocrDescription,
          bboxJson: fig.bbox,
          storageKey: figStorageKey,
          mimeType: fig.mimeType,
        };
      })
    );
    await db.insert(extractedFigures).values(figureRows);
  }

  const chunkDrafts = chunkPagesDeterministically(params.pages);
  if (chunkDrafts.length === 0) return params.chunkOffset;

  const chunkRows = chunkDrafts.map((draft, i) => {
    const id = crypto.randomUUID();
    const terms = buildTermFrequencies(draft.content);
    const tokenCount = Object.values(terms).reduce((a, b) => a + b, 0);
    return {
      id,
      documentId: params.documentId,
      studySetId: params.studySetId,
      userId: params.userId,
      pageNumber: draft.pageNumber,
      chunkIndex: params.chunkOffset + i,
      headingPath: draft.headingPath,
      content: draft.content,
      tokenCount,
      startSec: draft.startSec ?? null,
      endSec: draft.endSec ?? null,
      bm25TermsJson: terms,
    };
  });
  await db.insert(documentChunks).values(chunkRows);

  // Embed in batches (<= 32 chunks) to avoid API payload limits, then batch insert vectors.
  const embeddingRows: Array<{
    id: string;
    chunkId: string;
    studySetId: string;
    modelName: string;
    dimensions: number;
    vector: number[];
  }> = [];

  for (let i = 0; i < chunkRows.length; i += 32) {
    const batchSlice = chunkRows.slice(i, i + 32);
    const emb = await generateEmbeddingsBatch(
      batchSlice.map((c) => c.content),
      routerConfig
    );
    for (let j = 0; j < batchSlice.length; j++) {
      const vec = emb.vectors[j];
      if (!vec) continue;
      embeddingRows.push({
        id: crypto.randomUUID(),
        chunkId: batchSlice[j].id,
        studySetId: params.studySetId,
        modelName: emb.modelName,
        dimensions: emb.dimensions,
        vector: vec,
      });
    }
  }

  if (embeddingRows.length > 0) {
    await db.insert(embeddings).values(embeddingRows).onConflictDoNothing();
  }

  return params.chunkOffset + chunkRows.length;
}

async function seedConceptsFromPages(
  userId: string,
  studySetId: string,
  documentId: string,
  documentTitle: string,
  pages: ExtractedPage[]
): Promise<void> {
  const db = await getDb();
  const existing = await db
    .select({ id: knowledgeConcepts.id, label: knowledgeConcepts.label })
    .from(knowledgeConcepts)
    .where(eq(knowledgeConcepts.studySetId, studySetId));
  const existingLabels = new Set(existing.map((e) => e.label.toLowerCase()));

  // Deterministic lightweight concept extractor from headings & bold/key terms
  const candidates: Array<{ label: string; summary: string; pageNumber: number }> = [];
  for (const page of pages.slice(0, 12)) {
    const lines = page.textContent.split("\n").map((l) => l.trim());
    for (const line of lines) {
      if (line.startsWith("#") || (/^[A-Z][A-Za-z0-9\s-]{3,42}:/.test(line) && !line.includes("http"))) {
        const cleanLabel = line.replace(/^#+\s*/, "").split(":")[0].trim().slice(0, 48);
        if (cleanLabel.length >= 4 && !existingLabels.has(cleanLabel.toLowerCase())) {
          existingLabels.add(cleanLabel.toLowerCase());
          candidates.push({
            label: cleanLabel,
            summary: page.textContent.slice(0, 180).trim(),
            pageNumber: page.pageNumber,
          });
        }
      }
      if (candidates.length >= 6) break;
    }
    if (candidates.length >= 6) break;
  }

  if (candidates.length === 0 && pages.length > 0) {
    const fallbackLabel = documentTitle.replace(/\.[^.]+$/, "").slice(0, 42) || "Core Topic";
    if (!existingLabels.has(fallbackLabel.toLowerCase())) {
      candidates.push({
        label: fallbackLabel,
        summary: pages[0].textContent.slice(0, 180).trim(),
        pageNumber: pages[0].pageNumber,
      });
    }
  }

  let prevId: string | null = existing[0]?.id ?? null;
  for (const cand of candidates) {
    const id = crypto.randomUUID();
    await db.insert(knowledgeConcepts).values({
      id,
      userId,
      studySetId,
      label: cand.label,
      summary: cand.summary,
      masteryPct: 0,
      isWeak: true,
      dependsOnJson: prevId ? [prevId] : [],
      sourceCitationsJson: [
        {
          citationId: `cit-concept-${id.slice(0, 6)}`,
          documentId,
          documentTitle,
          chunkId: id,
          pageNumber: cand.pageNumber,
          excerpt: cand.summary,
        },
      ],
    });
    prevId = id;
  }
}

/**
 * Advances one resumable ingestion batch for a job. Supports 500+ page PDFs
 * without serverless timeouts by persisting cursorPage & progressPct per batch.
 */
export async function processIngestionStep(
  jobId: string,
  userId: string
): Promise<{
  status: string;
  stage: string;
  progressPct: number;
  processedPages: number;
  totalPages: number;
  errorDetail?: string | null;
}> {
  const db = await getDb();
  const jobRows = await db
    .select()
    .from(ingestionJobs)
    .where(and(eq(ingestionJobs.id, jobId), eq(ingestionJobs.userId, userId)))
    .limit(1);

  if (jobRows.length === 0) {
    throw new Error("Ingestion job not found");
  }
  const job = jobRows[0];
  if (job.status === "completed" || job.status === "failed") {
    return {
      status: job.status,
      stage: job.stage,
      progressPct: job.progressPct,
      processedPages: job.processedPages,
      totalPages: job.totalPages,
      errorDetail: job.errorDetail,
    };
  }

  const docRows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, job.documentId), eq(documents.userId, userId)))
    .limit(1);
  if (docRows.length === 0) {
    throw new Error("Document not found");
  }
  const doc = docRows[0];

  try {
    await db
      .update(ingestionJobs)
      .set({ status: "processing", stage: "parse", updatedAt: new Date() })
      .where(eq(ingestionJobs.id, job.id));

    if (doc.sourceType === "pdf") {
      const buf = await getObjectBuffer(doc.storageKey);
      if (!buf) throw new Error("Stored PDF object missing");

      const totalPages = job.totalPages > 0 ? job.totalPages : await getPdfPageCount(buf);
      const startPage = Math.max(1, job.cursorPage || 1);
      const endPage = Math.min(totalPages, startPage + job.batchSize - 1);

      const { pages, figures } = await extractPdfPageRange(buf, startPage, endPage);
      await persistPagesAndChunks({
        userId,
        studySetId: doc.studySetId,
        documentId: doc.id,
        pages,
        figures,
        chunkOffset: (startPage - 1) * 4,
      });

      const processed = endPage;
      const done = endPage >= totalPages;
      const progressPct = totalPages > 0 ? Math.round((processed / totalPages) * 100) : 100;

      if (done) {
        await seedConceptsFromPages(userId, doc.studySetId, doc.id, doc.title, pages);
      }

      await db
        .update(documents)
        .set({
          pageCount: totalPages,
          status: done ? "completed" : "processing",
          updatedAt: new Date(),
        })
        .where(eq(documents.id, doc.id));

      await db
        .update(ingestionJobs)
        .set({
          status: done ? "completed" : "processing",
          stage: done ? "done" : "chunk",
          cursorPage: endPage + 1,
          totalPages,
          processedPages: processed,
          progressPct,
          completedAt: done ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(ingestionJobs.id, job.id));

      return {
        status: done ? "completed" : "processing",
        stage: done ? "done" : "chunk",
        progressPct,
        processedPages: processed,
        totalPages,
      };
    }

    // Single-pass extraction for DOCX, PPTX, TXT, MD, Image, Audio, Video
    const buf = await getObjectBuffer(doc.storageKey);
    if (!buf) throw new Error("Stored source object missing");

    let pages: ExtractedPage[] = [];
    let figures: ExtractedFigureCandidate[] = [];

    if (doc.sourceType === "txt" || doc.sourceType === "md") {
      pages = await parsePlainOrMarkdown(buf, doc.sourceType === "md");
    } else if (doc.sourceType === "docx") {
      const parsed = await parseDocxBuffer(buf);
      pages = parsed.pages;
      figures = parsed.figures;
    } else if (doc.sourceType === "pptx") {
      const parsed = await parsePptxBuffer(buf);
      pages = parsed.pages;
      figures = parsed.figures;
    } else if (doc.sourceType === "image") {
      const routerCfg = await loadUserModelRouterConfig(userId);
      const openaiKey = routerCfg.apiKeys.openai || process.env.OPENAI_API_KEY?.trim();
      let ocrText = `[Image source: ${doc.title}] Uploaded image/handwritten note preserved for visual inspection and image-occlusion flashcard creation.`;
      let usedVision = false;

      if (openaiKey && buf.byteLength <= 4 * 1024 * 1024) {
        try {
          const b64 = buf.toString("base64");
          const res = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${openaiKey}`,
            },
            body: JSON.stringify({
              model: routerCfg.fastModel || "gpt-4o-mini",
              max_tokens: 900,
              messages: [
                {
                  role: "user",
                  content: [
                    {
                      type: "text",
                      text: "Transcribe all legible text, formulas, and diagram labels from this study image accurately.",
                    },
                    {
                      type: "image_url",
                      image_url: { url: `data:${doc.mimeType};base64,${b64}` },
                    },
                  ],
                },
              ],
            }),
            signal: AbortSignal.timeout(25_000),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
            };
            const extracted = json.choices?.[0]?.message?.content?.trim();
            if (extracted) {
              ocrText = extracted;
              usedVision = true;
            }
          }
        } catch {
          // Keep graceful metadata fallback
        }
      }

      pages = [
        {
          pageNumber: 1,
          label: "Image 1",
          textContent: ocrText,
          ocrUsed: usedVision,
        },
      ];
      figures = [
        {
          pageNumber: 1,
          figureIndex: 1,
          caption: doc.title,
          ocrDescription: ocrText.slice(0, 200),
          bbox: { x: 0, y: 0, width: 1, height: 1 },
          bytes: buf,
          mimeType: doc.mimeType,
        },
      ];
    } else if (doc.sourceType === "audio" || doc.sourceType === "video") {
      const routerCfg = await loadUserModelRouterConfig(userId);
      const openaiKey = routerCfg.apiKeys.openai || process.env.OPENAI_API_KEY?.trim();
      let transcript = `[Demo/Offline Media Transcript for ${doc.title}] Audio/video media stored safely (${Math.round(doc.byteSize / 1024)} KB). Configure an OpenAI Whisper key in Settings to run automated cloud speech-to-text transcription.`;
      if (openaiKey && buf.byteLength <= 24 * 1024 * 1024) {
        try {
          const form = new FormData();
          form.append("model", "whisper-1");
          form.append(
            "file",
            new Blob([new Uint8Array(buf)], { type: doc.mimeType }),
            doc.title
          );
          const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
            method: "POST",
            headers: { Authorization: `Bearer ${openaiKey}` },
            body: form,
            signal: AbortSignal.timeout(45_000),
          });
          if (res.ok) {
            const json = (await res.json()) as { text?: string };
            if (json.text?.trim()) {
              transcript = json.text.trim();
            }
          }
        } catch {
          // Graceful fallback
        }
      }
      pages = [
        {
          pageNumber: 1,
          label: "00:00",
          textContent: transcript,
          ocrUsed: false,
          startSec: 0,
          endSec: 60,
        },
      ];
    }

    await persistPagesAndChunks({
      userId,
      studySetId: doc.studySetId,
      documentId: doc.id,
      pages,
      figures,
      chunkOffset: 0,
    });
    await seedConceptsFromPages(userId, doc.studySetId, doc.id, doc.title, pages);

    const totalPages = Math.max(1, pages.length);
    await db
      .update(documents)
      .set({
        pageCount: totalPages,
        status: "completed",
        updatedAt: new Date(),
      })
      .where(eq(documents.id, doc.id));

    await db
      .update(ingestionJobs)
      .set({
        status: "completed",
        stage: "done",
        totalPages,
        processedPages: totalPages,
        progressPct: 100,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(ingestionJobs.id, job.id));

    return {
      status: "completed",
      stage: "done",
      progressPct: 100,
      processedPages: totalPages,
      totalPages,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Unknown ingestion error";
    await db
      .update(documents)
      .set({ status: "failed", errorMessage: detail, updatedAt: new Date() })
      .where(eq(documents.id, doc.id));
    await db
      .update(ingestionJobs)
      .set({
        status: "failed",
        errorDetail: detail,
        updatedAt: new Date(),
      })
      .where(eq(ingestionJobs.id, job.id));
    return {
      status: "failed",
      stage: "failed",
      progressPct: job.progressPct,
      processedPages: job.processedPages,
      totalPages: job.totalPages,
      errorDetail: detail,
    };
  }
}

export async function ingestPreparedPagesDirectly(params: {
  userId: string;
  studySetId: string;
  title: string;
  sourceType: "youtube" | "web" | "txt";
  sourceUrl?: string;
  pages: ExtractedPage[];
}): Promise<{ documentId: string; jobId: string; pageCount: number }> {
  const rawSummary = params.pages.map((p) => p.textContent).join("\n\n");
  const storageKey = buildStorageKey(
    params.userId,
    params.studySetId,
    `${params.sourceType}-${Date.now()}.txt`
  );
  await putObject(storageKey, Buffer.from(rawSummary, "utf8"), "text/plain");

  const { documentId, jobId } = await createDocumentAndJob({
    userId: params.userId,
    studySetId: params.studySetId,
    title: params.title,
    sourceType: params.sourceType,
    mimeType: "text/plain",
    storageKey,
    byteSize: Buffer.byteLength(rawSummary, "utf8"),
    sourceUrl: params.sourceUrl,
    totalPages: params.pages.length,
  });

  await persistPagesAndChunks({
    userId: params.userId,
    studySetId: params.studySetId,
    documentId,
    pages: params.pages,
    figures: [],
    chunkOffset: 0,
  });
  await seedConceptsFromPages(userIdFromParams(params), params.studySetId, documentId, params.title, params.pages);

  const db = await getDb();
  await db
    .update(documents)
    .set({
      pageCount: params.pages.length,
      status: "completed",
      updatedAt: new Date(),
    })
    .where(eq(documents.id, documentId));
  await db
    .update(ingestionJobs)
    .set({
      status: "completed",
      stage: "done",
      totalPages: params.pages.length,
      processedPages: params.pages.length,
      progressPct: 100,
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(ingestionJobs.id, jobId));

  return { documentId, jobId, pageCount: params.pages.length };
}

function userIdFromParams(params: { userId: string }): string {
  return params.userId;
}
