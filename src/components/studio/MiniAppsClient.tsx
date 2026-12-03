"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Code2, ExternalLink, Globe, Loader2, Save, Search, Share2, Sparkles } from "lucide-react";
import { MiniAppFrame } from "@/components/studio/MiniAppFrame";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface MiniAppRow {
  id: string;
  title: string;
  description: string;
  prompt: string;
  htmlCode: string;
  isPublic: boolean;
  shareSlug: string;
  isDemo: boolean;
}

export function MiniAppsClient() {
  const qc = useQueryClient();
  const [studySetId, setStudySetId] = useState("");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);

  const [galleryMode, setGalleryMode] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [activeId, setActiveId] = useState("");
  const [showEditor, setShowEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dirtyCodeMap, setDirtyCodeMap] = useState<Record<string, string>>({});

  const { data: ws } = useQuery<{ studySets: Array<{ id: string; title: string }> }>({
    queryKey: ["workspace-miniapps"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const { data } = useQuery<{ apps: MiniAppRow[] }>({
    queryKey: ["mini-apps", galleryMode, searchQ],
    queryFn: () => {
      const params = new URLSearchParams();
      if (galleryMode) params.set("gallery", "true");
      if (searchQ.trim()) params.set("q", searchQ.trim());
      return fetchJson(`/api/apps?${params.toString()}`, undefined, "Failed loading mini-apps");
    },
  });

  const effectiveStudySetId = studySetId || ws?.studySets[0]?.id || "";
  const effectiveActiveId = activeId || data?.apps[0]?.id || "";
  const activeApp = (data?.apps ?? []).find((a) => a.id === effectiveActiveId) ?? null;
  const currentEditCode = activeApp ? (dirtyCodeMap[activeApp.id] ?? activeApp.htmlCode) : "";

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !prompt.trim()) return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_app",
          studySetId: effectiveStudySetId || null,
          title: title.trim(),
          prompt: prompt.trim(),
        }),
      });
      const json = await parseJsonResponse<{ app: MiniAppRow }>(res, "Mini-app build failed");
      setActiveId(json.app.id);
      setDirtyCodeMap((m) => ({ ...m, [json.app.id]: json.app.htmlCode }));
      setTitle("");
      setPrompt("");
      await qc.invalidateQueries({ queryKey: ["mini-apps"] });
      setStatusMsg("Built and sandboxed interactive learning mini-app!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed building mini-app");
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveCode = async () => {
    if (!activeApp) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_app",
          id: activeApp.id,
          title: activeApp.title,
          description: activeApp.description,
          prompt: activeApp.prompt,
          htmlCode: currentEditCode,
        }),
      });
      const json = await parseJsonResponse<{ app?: MiniAppRow }>(res, "Failed saving mini-app HTML");
      if (json.app) {
        setDirtyCodeMap((m) => ({ ...m, [json.app!.id]: json.app!.htmlCode }));
        await qc.invalidateQueries({ queryKey: ["mini-apps"] });
        setStatusMsg("Saved updated mini-app HTML inside strict CSP wrapper.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleShare = async () => {
    if (!activeApp) return;
    setErrorMsg(null);
    try {
      const res = await fetch("/api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_share",
          id: activeApp.id,
          isPublic: !activeApp.isPublic,
        }),
      });
      await parseJsonResponse(res, "Failed updating share status");
      await qc.invalidateQueries({ queryKey: ["mini-apps"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Share toggle failed");
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)]">AI Mini-App Builder</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Generate isolated HTML/JS interactive simulators (`sandbox=&quot;allow-scripts&quot;`, strict
            CSP), customize source code, and share via public links.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGalleryMode(false)}
            className={`min-h-10 rounded-xl px-3.5 text-xs font-semibold ${
              !galleryMode ? "bg-[var(--accent)] text-white" : "border border-[var(--border-subtle)]"
            }`}
          >
            My Apps
          </button>
          <button
            type="button"
            onClick={() => setGalleryMode(true)}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold ${
              galleryMode ? "bg-[var(--accent)] text-white" : "border border-[var(--border-subtle)]"
            }`}
          >
            <Globe className="h-4 w-4" /> Public Gallery
          </button>
        </div>
      </header>

      <form
        onSubmit={handleGenerate}
        className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-6"
      >
        <select
          aria-label="Study Set context"
          value={effectiveStudySetId}
          onChange={(e) => setStudySetId(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
        >
          <option value="">General Simulation</option>
          {(ws?.studySets ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>

        <input
          type="text"
          required
          placeholder="Simulator title (e.g., Enzyme Kinetics Lab)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="sm:col-span-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />

        <input
          type="text"
          required
          placeholder="Describe interactive controls, formulas, and sliders..."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="sm:col-span-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />

        <button
          type="submit"
          disabled={generating}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Build App
        </button>
      </form>

      {statusMsg && (
        <div role="status" className="rounded-xl bg-[var(--emerald-soft)] px-4 py-2 text-xs text-[var(--emerald)]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <aside className="lg:col-span-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3 h-fit">
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="search"
              placeholder="Search mini-apps..."
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            {(data?.apps ?? []).map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => {
                  setActiveId(app.id);
                }}
                className={`w-full rounded-xl p-3 text-left text-xs ${
                  activeApp?.id === app.id
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                    : "hover:bg-[var(--bg-elevated)]"
                }`}
              >
                <div>{app.title}</div>
                <div className="text-[11px] font-normal text-[var(--text-muted)]">
                  {app.isPublic ? "Public Share Enabled" : "Private Workspace"}
                </div>
              </button>
            ))}
          </div>
        </aside>

        <section className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          {activeApp ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text-ink)]">{activeApp.title}</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Sandboxed origin · CSP-enforced · Resize postMessage validated
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowEditor((e) => !e)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold"
                  >
                    <Code2 className="h-3.5 w-3.5" /> {showEditor ? "Hide Source" : "Edit Source"}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleShare}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    {activeApp.isPublic ? "Disable Public Link" : "Publish Share Link"}
                  </button>
                  {activeApp.isPublic && (
                    <Link
                      href={`/mini-apps/share/${activeApp.shareSlug}`}
                      target="_blank"
                      className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open Shared URL
                    </Link>
                  )}
                </div>
              </div>

              {showEditor && (
                <div className="space-y-2">
                  <textarea
                    rows={10}
                    value={currentEditCode}
                    onChange={(e) =>
                      setDirtyCodeMap((m) => ({ ...m, [activeApp.id]: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono-code text-xs"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveCode}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Apply & Sandbox Code"}
                  </button>
                </div>
              )}

              <MiniAppFrame title={activeApp.title} htmlCode={activeApp.htmlCode} />
            </>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              Describe an interactive learning simulator above to generate and test it inside an
              isolated sandbox.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
