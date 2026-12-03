"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Link2, Loader2, Palette, Save, ShieldCheck, Trash2 } from "lucide-react";
import { useTheme } from "@/components/providers";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface SettingsPayload {
  settings: {
    theme: "system" | "light" | "dark";
    fastModel: string;
    reasoningModel: string;
    embeddingModel: string;
    voiceProvider: "openai" | "browser";
    preferredProvider: "auto" | "openai" | "gemini" | "anthropic" | "local" | "demo";
    localModelUrl: string;
    localModelAllowedInRuntime: boolean;
    serverEnvProviders: { openai: boolean; gemini: boolean; anthropic: boolean };
    byokConfigured: {
      openai: boolean;
      openaiHint: string | null;
      gemini: boolean;
      geminiHint: string | null;
      anthropic: boolean;
      anthropicHint: string | null;
    };
  };
}

interface LmsPayload {
  integrations: Array<{
    provider: string;
    status: string;
    verifiedAgainstLiveTenant: boolean;
    notes: string;
    requiredEnvVars: string[];
  }>;
}

export function SettingsClient() {
  const qc = useQueryClient();
  const { setTheme } = useTheme();

  const [preferredProvider, setPreferredProvider] = useState<
    "auto" | "openai" | "gemini" | "anthropic" | "local" | "demo" | null
  >(null);
  const [fastModel, setFastModel] = useState<string | null>(null);
  const [reasoningModel, setReasoningModel] = useState<string | null>(null);
  const [embeddingModel, setEmbeddingModel] = useState<string | null>(null);
  const [voiceProvider, setVoiceProvider] = useState<"openai" | "browser" | null>(null);
  const [localModelUrl, setLocalModelUrl] = useState<string | null>(null);
  const [selectedTheme, setSelectedTheme] = useState<"system" | "light" | "dark" | null>(null);

  const [openaiKey, setOpenaiKey] = useState("");
  const [geminiKey, setGeminiKey] = useState("");
  const [anthropicKey, setAnthropicKey] = useState("");
  const [saving, setSaving] = useState(false);

  // Canvas REST test
  const [canvasUrl, setCanvasUrl] = useState("https://canvas.instructure.com");
  const [canvasToken, setCanvasToken] = useState("");
  const [canvasStatus, setCanvasStatus] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data } = useQuery<SettingsPayload>({
    queryKey: ["user-settings"],
    queryFn: () => fetchJson("/api/settings", undefined, "Failed loading settings"),
  });

  const { data: lms } = useQuery<LmsPayload>({
    queryKey: ["lms-status"],
    queryFn: () => fetchJson("/api/lms", undefined, "Failed LMS load"),
  });

  const s = data?.settings;
  const effTheme = selectedTheme ?? s?.theme ?? "system";
  const effProvider = preferredProvider ?? s?.preferredProvider ?? "auto";
  const effFastModel = fastModel ?? s?.fastModel ?? "gpt-4o-mini";
  const effReasoningModel = reasoningModel ?? s?.reasoningModel ?? "gpt-4o";
  const effEmbeddingModel = embeddingModel ?? s?.embeddingModel ?? "text-embedding-3-small";
  const effVoiceProvider = voiceProvider ?? s?.voiceProvider ?? "openai";
  const effLocalModelUrl = localModelUrl ?? s?.localModelUrl ?? "";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme: effTheme,
          preferredProvider: effProvider,
          fastModel: effFastModel,
          reasoningModel: effReasoningModel,
          embeddingModel: effEmbeddingModel,
          voiceProvider: effVoiceProvider,
          localModelUrl: effLocalModelUrl,
          apiKeys: {
            ...(openaiKey.trim() ? { openai: openaiKey.trim() } : {}),
            ...(geminiKey.trim() ? { gemini: geminiKey.trim() } : {}),
            ...(anthropicKey.trim() ? { anthropic: anthropicKey.trim() } : {}),
          },
        }),
      });
      await parseJsonResponse(res, "Settings update failed");
      setTheme(effTheme);
      setOpenaiKey("");
      setGeminiKey("");
      setAnthropicKey("");
      await qc.invalidateQueries({ queryKey: ["user-settings"] });
      setNotice("Settings & encrypted BYOK credentials saved cleanly.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async (provider: "openai" | "gemini" | "anthropic") => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearProviders: [provider] }),
      });
      await parseJsonResponse(res, `Failed clearing ${provider} key`);
      await qc.invalidateQueries({ queryKey: ["user-settings"] });
      setNotice(`Cleared stored BYOK key for ${provider}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed clearing BYOK key");
    }
  };

  const handleTestCanvas = async (e: React.FormEvent) => {
    e.preventDefault();
    setCanvasStatus(null);
    try {
      const res = await fetch("/api/lms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: canvasUrl, apiToken: canvasToken }),
      });
      const json = await parseJsonResponse<{ courses?: unknown[] }>(res, "Canvas check failed");
      setCanvasStatus(`Connected cleanly! Discovered ${json.courses?.length ?? 0} Canvas course(s).`);
    } catch (err) {
      setCanvasStatus(
        `Status: ${err instanceof Error ? err.message : "Connection failed"} (live tenant unverified)`
      );
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-[var(--text-ink)]">
          Model Router, Encrypted BYOK & Workspace Settings
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Configure theme preferences, choose AI model routing profiles, store encrypted BYOK API
          keys (AES-256-GCM), and inspect LMS integrations.
        </p>
      </header>

      {notice && (
        <div role="status" className="rounded-xl bg-[var(--emerald-soft)] px-4 py-2.5 text-xs text-[var(--emerald)]">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2.5 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        {/* Appearance */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
            <Palette className="h-4 w-4 text-[var(--accent)]" /> Appearance
          </h2>
          <div className="flex gap-2">
            {(["system", "light", "dark"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setSelectedTheme(t);
                  setTheme(t);
                }}
                className={`min-h-10 rounded-xl px-4 text-xs font-semibold capitalize ${
                  effTheme === t
                    ? "bg-[var(--accent)] text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </section>

        {/* Model Router */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" /> Multi-Model Router Configuration
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[var(--text-muted)]">Preferred Provider</span>
              <select
                value={effProvider}
                onChange={(e) =>
                  setPreferredProvider(
                    e.target.value as "auto" | "openai" | "gemini" | "anthropic" | "local" | "demo"
                  )
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              >
                <option value="auto">Auto Route (Configured Keys)</option>
                <option value="openai">OpenAI</option>
                <option value="gemini">Google Gemini</option>
                <option value="anthropic">Anthropic Claude</option>
                <option value="local">Local OpenAI-Compatible Endpoint</option>
                <option value="demo">Explicit Demo Adapter</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[var(--text-muted)]">Fast Model</span>
              <input
                type="text"
                value={effFastModel}
                onChange={(e) => setFastModel(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[var(--text-muted)]">Reasoning Model</span>
              <input
                type="text"
                value={effReasoningModel}
                onChange={(e) => setReasoningModel(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[var(--text-muted)]">Embedding Model</span>
              <input
                type="text"
                value={effEmbeddingModel}
                onChange={(e) => setEmbeddingModel(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[var(--text-muted)]">Voice Provider</span>
              <select
                value={effVoiceProvider}
                onChange={(e) => setVoiceProvider(e.target.value as "openai" | "browser")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              >
                <option value="openai">OpenAI TTS / Whisper (when key set)</option>
                <option value="browser">Browser Speech Synthesis Only</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[var(--text-muted)]">
                Local Model Base URL (Ollama/vLLM)
              </span>
              <input
                type="url"
                placeholder="http://localhost:11434/v1"
                value={effLocalModelUrl}
                onChange={(e) => setLocalModelUrl(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </label>
          </div>
        </section>

        {/* Encrypted BYOK Vault */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
              <KeyRound className="h-4 w-4 text-[var(--accent)]" /> Bring Your Own Key (AES-256-GCM
              Encrypted)
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Keys are encrypted per-user before database storage and never returned in plaintext.
              Server env configured:{" "}
              <code>
                OpenAI={String(data?.settings.serverEnvProviders.openai ?? false)} · Gemini=
                {String(data?.settings.serverEnvProviders.gemini ?? false)} · Anthropic=
                {String(data?.settings.serverEnvProviders.anthropic ?? false)}
              </code>
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                {
                  id: "openai" as const,
                  label: "OpenAI API Key",
                  val: openaiKey,
                  setVal: setOpenaiKey,
                  configured: data?.settings.byokConfigured.openai,
                  hint: data?.settings.byokConfigured.openaiHint,
                },
                {
                  id: "gemini" as const,
                  label: "Gemini API Key",
                  val: geminiKey,
                  setVal: setGeminiKey,
                  configured: data?.settings.byokConfigured.gemini,
                  hint: data?.settings.byokConfigured.geminiHint,
                },
                {
                  id: "anthropic" as const,
                  label: "Anthropic API Key",
                  val: anthropicKey,
                  setVal: setAnthropicKey,
                  configured: data?.settings.byokConfigured.anthropic,
                  hint: data?.settings.byokConfigured.anthropicHint,
                },
              ] as const
            ).map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>{item.label}</span>
                  {item.configured && (
                    <button
                      type="button"
                      onClick={() => handleClearKey(item.id)}
                      className="inline-flex items-center gap-1 text-[var(--rose)]"
                    >
                      <Trash2 className="h-3 w-3" /> {item.hint}
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={item.val}
                  onChange={(e) => item.setVal(e.target.value)}
                  placeholder={item.configured ? "Replace existing encrypted key..." : "sk-..."}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save Configuration
          </button>
        </section>
      </form>

      {/* LMS Integration Connectors */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
          <Link2 className="h-4 w-4 text-[var(--accent)]" /> LMS Integration Foundations (LTI 1.3 &
          Canvas REST)
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(lms?.integrations ?? []).map((item) => (
            <div
              key={item.provider}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-xs space-y-1"
            >
              <div className="flex items-center justify-between font-bold">
                <span>{item.provider}</span>
                <span className="rounded bg-[var(--amber-soft)] px-2 py-0.5 text-[11px] text-[var(--amber)]">
                  {item.status} (live verified: {String(item.verifiedAgainstLiveTenant)})
                </span>
              </div>
              <p className="text-[var(--text-muted)]">{item.notes}</p>
            </div>
          ))}
        </div>

        <form onSubmit={handleTestCanvas} className="grid gap-2 sm:grid-cols-3 pt-2">
          <input
            type="url"
            required
            value={canvasUrl}
            onChange={(e) => setCanvasUrl(e.target.value)}
            placeholder="https://canvas.university.edu"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          />
          <input
            type="password"
            required
            value={canvasToken}
            onChange={(e) => setCanvasToken(e.target.value)}
            placeholder="Canvas Personal Access Token"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold"
          >
            Test Canvas Connection
          </button>
        </form>
        {canvasStatus && <p className="text-xs text-[var(--text-muted)]">{canvasStatus}</p>}
      </section>
    </div>
  );
}
