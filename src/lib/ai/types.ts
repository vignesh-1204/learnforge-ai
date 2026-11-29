export type ProviderName = "openai" | "gemini" | "anthropic" | "local" | "demo";

export interface ModelRouterConfig {
  preferredProvider: "auto" | ProviderName;
  fastModel: string;
  reasoningModel: string;
  embeddingModel: string;
  voiceProvider: "openai" | "browser";
  localModelUrl?: string;
  apiKeys: Partial<Record<"openai" | "gemini" | "anthropic", string>>;
}

export interface ChatCompletionOptions {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  tier?: "fast" | "reasoning";
  temperature?: number;
  maxTokens?: number;
  routerConfig?: Partial<ModelRouterConfig>;
}

export interface ChatCompletionResult {
  text: string;
  provider: ProviderName;
  model: string;
  isDemo: boolean;
}
