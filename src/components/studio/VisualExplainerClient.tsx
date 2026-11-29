"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, Pause, Play, PlaySquare, Sparkles } from "lucide-react";

interface ExplainerScene {
  id: string;
  title: string;
  durationSec: number;
  caption: string;
  narration: string;
  elements: Array<{
    id: string;
    kind: "node" | "arrow" | "formula" | "callout";
    x: number;
    y: number;
    w?: number;
    h?: number;
    x2?: number;
    y2?: number;
    label: string;
    accent?: string;
  }>;
}

interface VisualExplainerRow {
  id: string;
  title: string;
  topic: string;
  scenesJson: ExplainerScene[];
  isDemo: boolean;
}

export function VisualExplainerClient() {
  const qc = useQueryClient();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [studySetId, setStudySetId] = useState("");
  const [topic, setTopic] = useState("");
  const [generating, setGenerating] = useState(false);
  const [activeId, setActiveId] = useState("");
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [exportingWebm, setExportingWebm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: ws } = useQuery<{ studySets: Array<{ id: string; title: string }> }>({
    queryKey: ["workspace-explainer"],
    queryFn: async () => {
      const res = await fetch("/api/workspace");
      if (!res.ok) throw new Error("Failed workspace load");
      return res.json();
    },
  });

  const { data } = useQuery<{ explainers: VisualExplainerRow[] }>({
    queryKey: ["visual-explainers"],
    queryFn: async () => {
      const res = await fetch("/api/explainer");
      if (!res.ok) throw new Error("Failed loading explainers");
      return res.json();
    },
  });

  const effectiveStudySetId = studySetId || ws?.studySets[0]?.id || "";
  const effectiveActiveId = activeId || data?.explainers[0]?.id || "";
  const activeExplainer = (data?.explainers ?? []).find((e) => e.id === effectiveActiveId) ?? null;
  const currentScene = activeExplainer?.scenesJson[sceneIdx] ?? null;

  // Deterministic HTML5 Canvas 2D Motion Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !currentScene) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();

    const draw = (now: number) => {
      const elapsed = playing ? ((now - start) / 1000) % Math.max(3, currentScene.durationSec) : 2;
      const progress = Math.min(1, elapsed / 1.5);

      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle animated grid
      ctx.strokeStyle = "rgba(148, 163, 184, 0.1)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < canvas.width; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvas.height);
        ctx.stroke();
      }

      // Header bar
      ctx.fillStyle = "#4338ca";
      ctx.fillRect(0, 0, canvas.width, 46);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px system-ui, sans-serif";
      ctx.fillText(currentScene.title, 20, 29);

      // Elements scaled cleanly to 720x400 canvas
      currentScene.elements.forEach((el, idx) => {
        const delay = idx * 0.18;
        const alpha = Math.max(0.15, Math.min(1, (progress - delay + 0.35) * 1.6));
        ctx.save();
        ctx.globalAlpha = alpha;

        if (el.kind === "arrow") {
          const x1 = el.x;
          const y1 = el.y;
          const x2 = el.x2 ?? el.x + 120;
          const y2 = el.y2 ?? el.y;
          ctx.strokeStyle = "#38bdf8";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 + (x2 - x1) * Math.min(1, alpha), y1 + (y2 - y1) * Math.min(1, alpha));
          ctx.stroke();
        } else {
          const w = el.w ?? 200;
          const h = el.h ?? 70;
          ctx.fillStyle = el.kind === "formula" ? "#1e1b4b" : el.kind === "callout" ? "#064e3b" : "#1e293b";
          ctx.strokeStyle = el.accent || "#818cf8";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(el.x, el.y, w, h, 10);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = "#f8fafc";
          ctx.font = el.kind === "formula" ? "bold 14px monospace" : "600 13px system-ui, sans-serif";
          ctx.fillText(el.label.slice(0, 32), el.x + 12, el.y + 40);
        }
        ctx.restore();
      });

      // Bottom Caption Strip
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(0, canvas.height - 52, canvas.width, 52);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "13px system-ui, sans-serif";
      ctx.fillText(currentScene.caption.slice(0, 86), 20, canvas.height - 22);

      if (playing) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [currentScene, playing]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveStudySetId || !topic.trim()) return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/explainer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studySetId: effectiveStudySetId, topic: topic.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed generating explainer");
      setActiveId(json.explainer.id);
      setSceneIdx(0);
      setTopic("");
      await qc.invalidateQueries({ queryKey: ["visual-explainers"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setGenerating(false);
    }
  };

  const handleExportWebm = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined" || !("captureStream" in canvas)) {
      setErrorMsg("Client-side WebM video recording is unavailable in this browser.");
      return;
    }
    setExportingWebm(true);
    setPlaying(true);
    try {
      const stream = canvas.captureStream(24);
      const mr = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks: BlobPart[] = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunks, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${activeExplainer?.title.replace(/[^a-z0-9]/gi, "_") ?? "explainer"}.webm`;
        a.click();
        URL.revokeObjectURL(url);
        setExportingWebm(false);
      };
      mr.start();
      setTimeout(() => mr.stop(), 2500);
    } catch {
      setExportingWebm(false);
      setErrorMsg("Failed exporting WebM stream.");
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-[var(--text-ink)]">Visual Explainer Studio</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Generate multi-scene animated Canvas 2D diagrams with interactive timelines, voice
          narration, synchronized captions, and WebM video download.
        </p>
      </header>

      <form
        onSubmit={handleGenerate}
        className="flex flex-wrap gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      >
        <select
          aria-label="Study Set"
          value={effectiveStudySetId}
          onChange={(e) => setStudySetId(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
        >
          {(ws?.studySets ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <input
          type="text"
          required
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Concept to animate (e.g., Oxidative Phosphorylation Flow)..."
          className="w-full min-w-0 sm:flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={generating || !effectiveStudySetId}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Generate Animated Explainer
        </button>
      </form>

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <aside className="lg:col-span-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2 h-fit">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Explainers ({data?.explainers.length ?? 0})
          </h2>
          {(data?.explainers ?? []).map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => {
                setActiveId(ex.id);
                setSceneIdx(0);
              }}
              className={`w-full rounded-xl p-3 text-left text-xs ${
                activeExplainer?.id === ex.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <div>{ex.title}</div>
              <div className="text-[11px] font-normal text-[var(--text-muted)]">
                {ex.scenesJson.length} animated scenes
              </div>
            </button>
          ))}
        </aside>

        <section className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          {activeExplainer && currentScene ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text-ink)]">
                  <PlaySquare className="h-5 w-5 text-[var(--accent)]" />
                  {activeExplainer.title}
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold"
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? "Pause" : "Play"}
                  </button>
                  <button
                    type="button"
                    disabled={exportingWebm}
                    onClick={handleExportWebm}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exportingWebm ? "Recording WebM..." : "Export WebM"}
                  </button>
                </div>
              </div>

              <canvas
                ref={canvasRef}
                width={720}
                height={400}
                className="w-full rounded-2xl border border-[var(--border-subtle)]"
              />

              {/* Timeline Scene Switcher */}
              <div className="flex flex-wrap gap-2">
                {activeExplainer.scenesJson.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSceneIdx(idx);
                      if ("speechSynthesis" in window) {
                        window.speechSynthesis.cancel();
                        window.speechSynthesis.speak(new SpeechSynthesisUtterance(s.narration));
                      }
                    }}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                      sceneIdx === idx
                        ? "bg-[var(--accent)] text-white"
                        : "bg-[var(--bg-elevated)] text-[var(--text-ink)]"
                    }`}
                  >
                    Scene {idx + 1}: {s.title}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-ink)]">
                <strong>Narration:</strong> {currentScene.narration}
              </div>
            </>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              Enter a topic above to render a multi-scene animated visual explanation.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
