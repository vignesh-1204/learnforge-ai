import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { documentChunks, documents, embeddings } from "@/db/schema";
import { generateEmbeddingsBatch } from "@/lib/ai/embeddings";
import { loadUserModelRouterConfig } from "@/lib/ai/router";
import { hybridRankChunks, type RankedChunkResult, type SearchableChunk } from "./bm25";

export async function retrieveGroundedChunks(params: {
  userId: string;
  studySetId: string;
  query: string;
  topK?: number;
}): Promise<RankedChunkResult[]> {
  const db = await getDb();
  const rows = await db
    .select({
      chunkId: documentChunks.id,
      documentId: documentChunks.documentId,
      documentTitle: documents.title,
      pageNumber: documentChunks.pageNumber,
      startSec: documentChunks.startSec,
      endSec: documentChunks.endSec,
      headingPath: documentChunks.headingPath,
      content: documentChunks.content,
      tokenCount: documentChunks.tokenCount,
      bm25Terms: documentChunks.bm25TermsJson,
    })
    .from(documentChunks)
    .innerJoin(documents, eq(documentChunks.documentId, documents.id))
    .where(
      and(
        eq(documentChunks.studySetId, params.studySetId),
        eq(documentChunks.userId, params.userId),
        isNull(documents.deletedAt)
      )
    );

  if (rows.length === 0) return [];

  const embRows = await db
    .select({
      chunkId: embeddings.chunkId,
      modelName: embeddings.modelName,
      vector: embeddings.vector,
    })
    .from(embeddings)
    .where(eq(embeddings.studySetId, params.studySetId));

  const embMap = new Map<string, { modelName: string; vector: number[] }>();
  for (const e of embRows) {
    if (!embMap.has(e.chunkId)) {
      embMap.set(e.chunkId, { modelName: e.modelName, vector: e.vector });
    }
  }

  let queryVector: number[] | null = null;
  const firstEmb = embRows[0];
  if (firstEmb) {
    const cfg = await loadUserModelRouterConfig(params.userId);
    const batch = await generateEmbeddingsBatch([params.query], {
      ...cfg,
      embeddingModel: firstEmb.modelName.startsWith("demo-")
        ? undefined
        : firstEmb.modelName,
    });
    if (
      batch.vectors[0] &&
      batch.vectors[0].length === firstEmb.vector.length
    ) {
      queryVector = batch.vectors[0];
    }
  }

  const searchable: SearchableChunk[] = rows.map((r) => ({
    chunkId: r.chunkId,
    documentId: r.documentId,
    documentTitle: r.documentTitle,
    pageNumber: r.pageNumber,
    startSec: r.startSec,
    endSec: r.endSec,
    headingPath: r.headingPath,
    content: r.content,
    tokenCount: r.tokenCount,
    bm25Terms: r.bm25Terms ?? {},
    vector: embMap.get(r.chunkId)?.vector ?? null,
  }));

  return hybridRankChunks(params.query, queryVector, searchable, params.topK ?? 8);
}
