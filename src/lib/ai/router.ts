import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { userSettings } from "@/db/schema";
import { decryptUserSecret } from "@/lib/security/crypto";
import { isLocalModelUrlPermitted } from "@/lib/security/ssrf";
import type { ChatCompletionOptions, ChatCompletionResult, ModelRouterConfig, ProviderName } from "./types";

export async function loadUserModelRouterConfig(userId: string): Promise<ModelRouterConfig> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  const row = rows[0];
  const apiKeys: ModelRouterConfig["apiKeys"] = {};
  if (row?.encryptedKeysJson) {
    for (const prov of ["openai", "gemini", "anthropic"] as const) {
      const blob = row.encryptedKeysJson[prov];
      if (blob) {
        try {
          apiKeys[prov] = decryptUserSecret(blob, userId, prov);
        } catch {
          // Ignore corrupted/rotated key gracefully
        }
      }
    }
  }

  return {
    preferredProvider: (row?.preferredProvider as ModelRouterConfig["preferredProvider"]) ?? "auto",
    fastModel: row?.fastModel ?? "gpt-4o-mini",
    reasoningModel: row?.reasoningModel ?? "gpt-4o",
    embeddingModel: row?.embeddingModel ?? "text-embedding-3-small",
    voiceProvider: (row?.voiceProvider as "openai" | "browser") ?? "openai",
    localModelUrl: row?.localModelUrl ?? "",
    apiKeys,
  };
}

function resolveEffectiveProvider(cfg: ModelRouterConfig): {
  provider: ProviderName;
  apiKey?: string;
  model: string;
} {
  const openaiKey = cfg.apiKeys.openai || process.env.OPENAI_API_KEY?.trim();
  const geminiKey = cfg.apiKeys.gemini || process.env.GEMINI_API_KEY?.trim();
  const anthropicKey = cfg.apiKeys.anthropic || process.env.ANTHROPIC_API_KEY?.trim();

  const pick = (order: ProviderName[]): { provider: ProviderName; apiKey?: string; model: string } => {
    for (const p of order) {
      if (p === "openai" && openaiKey) return { provider: "openai", apiKey: openaiKey, model: cfg.fastModel };
      if (p === "gemini" && geminiKey) {
        return { provider: "gemini", apiKey: geminiKey, model: "gemini-2.5-flash" };
      }
      if (p === "anthropic" && anthropicKey) {
        return { provider: "anthropic", apiKey: anthropicKey, model: "claude-sonnet-4-20250514" };
      }
      if (p === "local" && cfg.localModelUrl && isLocalModelUrlPermitted(cfg.localModelUrl)) {
        return { provider: "local", model: cfg.fastModel || "llama3.2" };
      }
    }
    return { provider: "demo", model: "demo-grounded-synthesizer" };
  };

  if (cfg.preferredProvider !== "auto" && cfg.preferredProvider !== "demo") {
    return pick([cfg.preferredProvider, "openai", "gemini", "anthropic", "local"]);
  }
  return pick(["openai", "gemini", "anthropic", "local"]);
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string | undefined,
  model: string,
  opts: ChatCompletionOptions
): Promise<string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const timeoutMs = opts.tier === "reasoning" ? 45_000 : 22_000;
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      temperature: opts.temperature ?? 0.3,
      max_tokens: opts.maxTokens ?? 1800,
      messages: [{ role: "system", content: opts.system }, ...opts.messages],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI-compatible error ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

async function callGemini(apiKey: string, model: string, opts: ChatCompletionOptions): Promise<string> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.system }] },
        contents: opts.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          temperature: opts.temperature ?? 0.3,
          maxOutputTokens: opts.maxTokens ?? 1800,
        },
      }),
      signal: AbortSignal.timeout(45_000),
    }
  );
  if (!res.ok) {
    throw new Error(`Gemini API error ${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}

async function callAnthropic(apiKey: string, model: string, opts: ChatCompletionOptions): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: opts.maxTokens ?? 1800,
      temperature: opts.temperature ?? 0.3,
      system: opts.system,
      messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    throw new Error(`Anthropic API error ${res.status}`);
  }
  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  return data.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("") ?? "";
}

function buildDemoFallbackText(opts: ChatCompletionOptions): string {
  const lastUser = opts.messages.at(-1)?.content ?? "";
  // Extract citation IDs present in prompt context so demo responses remain grounded in real retrieved chunks
  const citMatches = [...lastUser.matchAll(/citation_id="([^"]+)"/g)].map((m) => m[1]);
  const excerptMatches = [...lastUser.matchAll(/<retrieved_source[^>]*>\n([\s\S]*?)\n<\/retrieved_source>/g)]
    .map((m) => m[1].trim().slice(0, 220))
    .slice(0, 3);

  const citLine = citMatches.length > 0 ? ` [${citMatches[0]}]` : "";
  const summaryBody =
    excerptMatches.length > 0
      ? excerptMatches.map((ex, i) => `${i + 1}. ${ex} [${citMatches[i] ?? citMatches[0] ?? "source"}]`).join("\n")
      : "No matching passages were found in the active study set for this prompt.";

  return `[Demo Mode — No external LLM key configured or provider unavailable]\n\nGrounded synthesis from your active study set${citLine}:\n\n${summaryBody}\n\nConfigure an OpenAI, Gemini, or Anthropic API key in Settings (or set server env vars) to enable full generative reasoning.`;
}

export async function generateGroundedCompletion(
  userId: string,
  opts: ChatCompletionOptions
): Promise<ChatCompletionResult> {
  const baseConfig = await loadUserModelRouterConfig(userId);
  const merged: ModelRouterConfig = {
    ...baseConfig,
    ...opts.routerConfig,
    apiKeys: { ...baseConfig.apiKeys, ...opts.routerConfig?.apiKeys },
  };
  const selected = resolveEffectiveProvider(merged);
  const model =
    selected.provider === "openai"
      ? opts.tier === "reasoning"
        ? merged.reasoningModel || "gpt-4o"
        : merged.fastModel || "gpt-4o-mini"
      : selected.model;

  if (selected.provider === "demo") {
    return {
      text: buildDemoFallbackText(opts),
      provider: "demo",
      model: selected.model,
      isDemo: true,
    };
  }

  try {
    let text = "";
    if (selected.provider === "openai") {
      text = await callOpenAiCompatible("https://api.openai.com/v1", selected.apiKey, model, opts);
    } else if (selected.provider === "gemini" && selected.apiKey) {
      text = await callGemini(selected.apiKey, model, opts);
    } else if (selected.provider === "anthropic" && selected.apiKey) {
      text = await callAnthropic(selected.apiKey, model, opts);
    } else if (selected.provider === "local" && merged.localModelUrl) {
      text = await callOpenAiCompatible(`${merged.localModelUrl.replace(/\/$/, "")}/v1`, undefined, model, opts);
    }
    if (!text) throw new Error("Empty provider response");
    return {
      text,
      provider: selected.provider,
      model,
      isDemo: false,
    };
  } catch {
    return {
      text: buildDemoFallbackText(opts),
      provider: "demo",
      model: "demo-fallback",
      isDemo: true,
    };
  }
}

export async function generateStructuredJson<T>(
  userId: string,
  opts: ChatCompletionOptions,
  parseFn: (rawJson: unknown) => T,
  fallbackFn: () => T
): Promise<{ data: T; provider: ProviderName; model: string; isDemo: boolean }> {
  const result = await generateGroundedCompletion(userId, {
    ...opts,
    system: `${opts.system}\n\nRespond ONLY with valid JSON (no markdown fences or commentary).`,
  });
  if (result.isDemo) {
    return {
      data: fallbackFn(),
      provider: result.provider,
      model: result.model,
      isDemo: true,
    };
  }

  try {
    const cleaned = result.text
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned);
    return {
      data: parseFn(parsed),
      provider: result.provider,
      model: result.model,
      isDemo: false,
    };
  } catch {
    return {
      data: fallbackFn(),
      provider: "demo",
      model: `${result.model}-fallback`,
      isDemo: true,
    };
  }
}
