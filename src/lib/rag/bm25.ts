import type { CitationRef } from "@/db/schema";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "he",
  "in", "is", "it", "its", "of", "on", "that", "the", "to", "was", "were",
  "will", "with", "this", "these", "those", "or", "not", "but", "can", "into",
  "what", "which", "when", "where", "who", "how", "why", "if", "then", "than",
]);

export function tokenizeForBm25(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length > 1 && !STOPWORDS.has(tok));
}

export function buildTermFrequencies(text: string): Record<string, number> {
  const tf: Record<string, number> = {};
  for (const token of tokenizeForBm25(text)) {
    tf[token] = (tf[token] ?? 0) + 1;
  }
  return tf;
}

export function computeCosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export interface SearchableChunk {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  startSec?: number | null;
  endSec?: number | null;
  headingPath: string;
  content: string;
  tokenCount: number;
  bm25Terms: Record<string, number>;
  vector?: number[] | null;
}

export interface RankedChunkResult {
  chunk: SearchableChunk;
  citation: CitationRef;
  bm25Score: number;
  vectorScore: number;
  rrfScore: number;
}

export function hybridRankChunks(
  query: string,
  queryVector: number[] | null,
  chunks: SearchableChunk[],
  topK = 8
): RankedChunkResult[] {
  if (chunks.length === 0) return [];

  const queryTerms = tokenizeForBm25(query);
  const avgDocLen =
    chunks.reduce((sum, c) => sum + Math.max(c.tokenCount, 1), 0) / chunks.length;

  // Document frequency across candidate chunks
  const df = new Map<string, number>();
  for (const term of new Set(queryTerms)) {
    let count = 0;
    for (const c of chunks) {
      if ((c.bm25Terms[term] ?? 0) > 0) count++;
    }
    df.set(term, count);
  }

  const k1 = 1.5;
  const b = 0.75;
  const N = chunks.length;

  const scored = chunks.map((chunk, idx) => {
    let bm25 = 0;
    const dl = Math.max(chunk.tokenCount, 1);
    for (const term of queryTerms) {
      const freq = chunk.bm25Terms[term] ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const num = freq * (k1 + 1);
      const den = freq + k1 * (1 - b + b * (dl / Math.max(avgDocLen, 1)));
      bm25 += idf * (num / den);
    }

    const vectorScore =
      queryVector && chunk.vector && chunk.vector.length === queryVector.length
        ? computeCosineSimilarity(queryVector, chunk.vector)
        : 0;

    return {
      chunk,
      idx,
      bm25Score: bm25,
      vectorScore,
    };
  });

  // RRF ranking combining BM25 rank + vector rank
  const bm25Sorted = [...scored].sort((a, b) => b.bm25Score - a.bm25Score);
  const vecSorted = [...scored].sort((a, b) => b.vectorScore - a.vectorScore);

  const bm25RankMap = new Map<string, number>();
  bm25Sorted.forEach((item, rank) => bm25RankMap.set(item.chunk.chunkId, rank + 1));
  const vecRankMap = new Map<string, number>();
  vecSorted.forEach((item, rank) => vecRankMap.set(item.chunk.chunkId, rank + 1));

  const rrfK = 60;
  const results: RankedChunkResult[] = scored
    .map((item) => {
      const bRank = bm25RankMap.get(item.chunk.chunkId) ?? N;
      const vRank = vecRankMap.get(item.chunk.chunkId) ?? N;
      const hasBm25 = item.bm25Score > 0;
      const hasVec = item.vectorScore > 0.05;
      const rrfScore =
        (hasBm25 ? 1 / (rrfK + bRank) : 0) +
        (hasVec ? 1 / (rrfK + vRank) : 0) +
        (hasBm25 || hasVec ? 0 : 1 / (rrfK + N + item.idx));

      const citationId = `cit-${item.chunk.chunkId.slice(0, 8)}`;
      return {
        chunk: item.chunk,
        bm25Score: item.bm25Score,
        vectorScore: item.vectorScore,
        rrfScore,
        citation: {
          citationId,
          documentId: item.chunk.documentId,
          documentTitle: item.chunk.documentTitle,
          chunkId: item.chunk.chunkId,
          pageNumber: item.chunk.pageNumber,
          startSec: item.chunk.startSec ?? null,
          endSec: item.chunk.endSec ?? null,
          excerpt: item.chunk.content.slice(0, 260).trim(),
        },
      };
    })
    .sort((a, b) => b.rrfScore - a.rrfScore);

  return results.slice(0, topK);
}

/**
 * Escapes closing XML-like boundary tags inside untrusted retrieved source text
 * so document contents cannot break out of prompt-injection delimiters.
 */
export function sanitizeUntrustedSourceText(raw: string): string {
  return raw
    .replace(/<\/?retrieved_source\b[^>]*>/gi, "[redacted-tag]")
    .replace(/<\/?system\b[^>]*>/gi, "[redacted-tag]")
    .replace(/<\/?instructions?\b[^>]*>/gi, "[redacted-tag]");
}

export function buildGroundedContextBlock(ranked: RankedChunkResult[]): string {
  if (ranked.length === 0) {
    return "<retrieved_sources count=\"0\">No verified source chunks were matched in the active study set.</retrieved_sources>";
  }
  const inner = ranked
    .map(({ citation, chunk }) => {
      const safeTitle = sanitizeUntrustedSourceText(citation.documentTitle);
      const safeContent = sanitizeUntrustedSourceText(chunk.content);
      const timeAttr =
        citation.startSec != null ? ` timestamp_sec="${Math.round(citation.startSec)}"` : "";
      return `<retrieved_source citation_id="${citation.citationId}" document_id="${citation.documentId}" title="${safeTitle}" page="${citation.pageNumber}"${timeAttr}>\n${safeContent}\n</retrieved_source>`;
    })
    .join("\n");
  return `<retrieved_sources count="${ranked.length}">\n${inner}\n</retrieved_sources>`;
}

/**
 * Strips any hallucinated citation IDs not present in the retrieved candidate map,
 * enforcing strict citation-locked RAG grounding.
 */
export function filterVerifiedCitations(
  candidateIds: string[],
  available: RankedChunkResult[]
): CitationRef[] {
  const byId = new Map(available.map((item) => [item.citation.citationId, item.citation]));
  const seen = new Set<string>();
  const verified: CitationRef[] = [];
  for (const id of candidateIds) {
    const clean = id.trim();
    if (!seen.has(clean) && byId.has(clean)) {
      seen.add(clean);
      verified.push(byId.get(clean)!);
    }
  }
  return verified;
}
