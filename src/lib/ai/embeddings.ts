import type { ModelRouterConfig } from "./types";

const DEMO_EMBEDDING_DIMS = 128;

/**
 * Deterministic hashed n-gram embedding fallback used ONLY when no external
 * embedding provider key is available or during offline/demo ingestion.
 */
export function computeDeterministicEmbedding(text: string): number[] {
  const vec = new Array<number>(DEMO_EMBEDDING_DIMS).fill(0);
  const clean = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const tokens = clean.split(/\s+/).filter((t) => t.length > 1);

  for (const tok of tokens) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = (h >>> 0) % DEMO_EMBEDDING_DIMS;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign;

    // Character trigram hashing captures morphological similarity
    for (let i = 0; i <= tok.length - 3; i++) {
      const tri = tok.slice(i, i + 3);
      let th = 2166136261;
      for (let j = 0; j < tri.length; j++) {
        th ^= tri.charCodeAt(j);
        th = Math.imul(th, 16777619);
      }
      const tidx = (th >>> 0) % DEMO_EMBEDDING_DIMS;
      vec[tidx] += 0.5;
    }
  }

  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export interface EmbeddingBatchResult {
  modelName: string;
  dimensions: number;
  vectors: number[][];
  isDemo: boolean;
}

export async function generateEmbeddingsBatch(
  texts: string[],
  config?: Partial<ModelRouterConfig>
): Promise<EmbeddingBatchResult> {
  if (texts.length === 0) {
    return { modelName: "demo-hash-128", dimensions: DEMO_EMBEDDING_DIMS, vectors: [], isDemo: true };
  }

  const openaiKey = config?.apiKeys?.openai ?? process.env.OPENAI_API_KEY?.trim();
  const geminiKey = config?.apiKeys?.gemini ?? process.env.GEMINI_API_KEY?.trim();
  const requestedModel = config?.embeddingModel ?? "text-embedding-3-small";

  if (openaiKey && !requestedModel.includes("embedding-001") && !requestedModel.includes("text-embedding-004")) {
    try {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: requestedModel || "text-embedding-3-small",
          input: texts.map((t) => t.slice(0, 6000)),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          data: Array<{ embedding: number[]; index: number }>;
        };
        const ordered = [...json.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
        const dims = ordered[0]?.length ?? 1536;
        return {
          modelName: requestedModel || "text-embedding-3-small",
          dimensions: dims,
          vectors: ordered,
          isDemo: false,
        };
      }
    } catch {
      // Fall through cleanly to next provider or labeled demo embedding
    }
  }

  if (geminiKey) {
    try {
      const model = "text-embedding-004";
      const vectors: number[][] = [];
      for (const text of texts) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              model: `models/${model}`,
              content: { parts: [{ text: text.slice(0, 6000) }] },
            }),
            signal: AbortSignal.timeout(15_000),
          }
        );
        if (!res.ok) throw new Error("Gemini embed failed");
        const data = (await res.json()) as { embedding?: { values?: number[] } };
        if (!data.embedding?.values) throw new Error("Missing Gemini values");
        vectors.push(data.embedding.values);
      }
      return {
        modelName: model,
        dimensions: vectors[0]?.length ?? 768,
        vectors,
        isDemo: false,
      };
    } catch {
      // Fall through to demo embedding
    }
  }

  return {
    modelName: "demo-hash-128",
    dimensions: DEMO_EMBEDDING_DIMS,
    vectors: texts.map(computeDeterministicEmbedding),
    isDemo: true,
  };
}
