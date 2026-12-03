"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AudioLines, Download, HardDrive, Loader2, Play, Send, Sparkles, Square } from "lucide-react";
import { getOfflineAudio, saveOfflineAudio } from "@/lib/offline/indexeddb";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface AudioRecapRow {
  id: string;
  studySetId: string;
  title: string;
  format: "single_host" | "two_host";
  durationTargetMin: number;
  tone: string;
  selectedChaptersJson: string[];
  scriptJson: Array<{ speaker: string; text: string; startSec: number; chapter: string }>;
  audioMimeType: string;
  resumeOffsetSec: number;
  isDemo: boolean;
}

export function AudioRecapClient() {
  const qc = useQueryClient();
  const [studySetId, setStudySetId] = useState("");
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<"single_host" | "two_host">("two_host");
  const [durationTargetMin, setDurationTargetMin] = useState<3 | 10 | 20>(10);
  const [tone, setTone] = useState<"exam_cram" | "deep_intuition" | "conversational">(
    "deep_intuition"
  );
  const [chaptersText, setChaptersText] = useState("");
  const [generating, setGenerating] = useState(false);

  const [activeId, setActiveId] = useState("");
  const [speed, setSpeed] = useState<number>(1);
  const [speakingLineIdx, setSpeakingLineIdx] = useState<number | null>(null);
  const [currentSec, setCurrentSec] = useState<number>(0);
  const [qaText, setQaText] = useState("");
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: ws } = useQuery<{ studySets: Array<{ id: string; title: string }> }>({
    queryKey: ["workspace-audio"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const { data } = useQuery<{ recaps: AudioRecapRow[] }>({
    queryKey: ["audio-recaps"],
    queryFn: () => fetchJson("/api/audio", undefined, "Failed fetching audio recaps"),
  });

  const effectiveStudySetId = studySetId || ws?.studySets[0]?.id || "";
  const effectiveActiveId = activeId || data?.recaps[0]?.id || "";
  const activeRecap = (data?.recaps ?? []).find((r) => r.id === effectiveActiveId) ?? null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveStudySetId) {
      setErrorMsg("Select or create a Study Set first.");
      return;
    }
    setGenerating(true);
    setErrorMsg(null);
    try {
      const chapters = chaptersText
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      const res = await fetch("/api/audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_recap",
          studySetId: effectiveStudySetId,
          title: title.trim() || undefined,
          format,
          durationTargetMin,
          tone,
          selectedChapters: chapters,
        }),
      });
      const json = await parseJsonResponse<{ recap: { id: string } }>(
        res,
        "Audio generation failed"
      );
      setActiveId(json.recap.id);
      setTitle("");
      await qc.invalidateQueries({ queryKey: ["audio-recaps"] });
      setStatusMsg("Generated granular audio recap & dialogue script!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setGenerating(false);
    }
  };

  const playDialogueFrom = (startIndex: number) => {
    if (!activeRecap || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const lines = activeRecap.scriptJson.slice(startIndex);
    const speakNext = (idxOffset: number) => {
      if (idxOffset >= lines.length) {
        setSpeakingLineIdx(null);
        return;
      }
      const absIdx = startIndex + idxOffset;
      const line = lines[idxOffset];
      setSpeakingLineIdx(absIdx);
      setCurrentSec(line.startSec);
      const utt = new SpeechSynthesisUtterance(line.text);
      utt.rate = speed;
      utt.onend = () => speakNext(idxOffset + 1);
      window.speechSynthesis.speak(utt);
    };
    speakNext(0);
  };

  const stopDialogue = async () => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeakingLineIdx(null);
    if (activeRecap) {
      await fetch("/api/audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_progress",
          recapId: activeRecap.id,
          resumeOffsetSec: currentSec,
        }),
      });
    }
  };

  const handleSaveOfflineAudio = async () => {
    if (!activeRecap) return;
    const res = await fetch(`/api/audio?downloadId=${activeRecap.id}`);
    if (!res.ok) return;
    const blob = await res.blob();
    await saveOfflineAudio({
      recapId: activeRecap.id,
      title: activeRecap.title,
      mimeType: activeRecap.audioMimeType,
      blob,
      savedAt: new Date().toISOString(),
    });
    const check = await getOfflineAudio(activeRecap.id);
    if (check) {
      setStatusMsg(`Cached "${activeRecap.title}" in browser IndexedDB for offline listening.`);
    }
  };

  const handleAskTimestamp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecap || !qaText.trim()) return;
    setErrorMsg(null);
    try {
      const res = await fetch("/api/audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ask_timestamp",
          recapId: activeRecap.id,
          timestampSec: currentSec,
          question: qaText.trim(),
        }),
      });
      const json = await parseJsonResponse<{ answer: string }>(res, "Timestamp Q&A failed");
      setQaAnswer(json.answer);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Timestamp Q&A failed");
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-[var(--text-ink)]">Audio Recap Studio</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Control format (1 or 2 hosts), duration (3/10/20m), chapter focus, tone, playback
          speed (`0.75x–2.5x`), offline download, and ask questions at any timestamp.
        </p>
      </header>

      <form
        onSubmit={handleGenerate}
        className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-6"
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
          placeholder="Recap title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />

        <select
          aria-label="Host Format"
          value={format}
          onChange={(e) => setFormat(e.target.value as "single_host" | "two_host")}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        >
          <option value="two_host">2 Hosts (Dialogue)</option>
          <option value="single_host">1 Host (Solo Brief)</option>
        </select>

        <select
          aria-label="Duration Target"
          value={durationTargetMin}
          onChange={(e) => setDurationTargetMin(Number(e.target.value) as 3 | 10 | 20)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        >
          <option value={3}>3 min (Quick)</option>
          <option value={10}>10 min (Standard)</option>
          <option value={20}>20 min (Deep Dive)</option>
        </select>

        <select
          aria-label="Tone Mode"
          value={tone}
          onChange={(e) =>
            setTone(e.target.value as "exam_cram" | "deep_intuition" | "conversational")
          }
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        >
          <option value="deep_intuition">Deep Intuition</option>
          <option value="exam_cram">Exam-Cram Mode</option>
          <option value="conversational">Conversational</option>
        </select>

        <button
          type="submit"
          disabled={generating || !effectiveStudySetId}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Generate Audio
        </button>

        <input
          type="text"
          placeholder="Optional focus chapters/topics comma-separated (e.g., Chapter 1, Chapter 4)"
          value={chaptersText}
          onChange={(e) => setChaptersText(e.target.value)}
          className="sm:col-span-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />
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
        <aside className="lg:col-span-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2 h-fit">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Saved Recaps ({data?.recaps.length ?? 0})
          </h2>
          {(data?.recaps ?? []).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setActiveId(r.id);
                setCurrentSec(r.resumeOffsetSec ?? 0);
              }}
              className={`w-full rounded-xl p-3 text-left text-xs ${
                activeRecap?.id === r.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <div>{r.title}</div>
              <div className="text-[11px] font-normal text-[var(--text-muted)]">
                {r.format.replace("_", " ")} · {r.durationTargetMin}m · {r.tone.replace("_", " ")}
              </div>
            </button>
          ))}
        </aside>

        <section className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          {activeRecap ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text-ink)]">
                    <AudioLines className="h-5 w-5 text-[var(--accent)]" />
                    {activeRecap.title}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Current timestamp: {currentSec}s · Speed: {speed}x
                    {activeRecap.isDemo ? " · Demo Script Mode" : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveOfflineAudio}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold"
                  >
                    <HardDrive className="h-3.5 w-3.5" /> Save Offline
                  </button>
                  <a
                    href={`/api/audio?downloadId=${activeRecap.id}`}
                    download
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" /> Audio File
                  </a>
                </div>
              </div>

              <audio
                controls
                src={`/api/audio?downloadId=${activeRecap.id}`}
                onTimeUpdate={(e) => setCurrentSec(Math.round(e.currentTarget.currentTime))}
                className="w-full"
              />

              {/* Granular Speed & Voice Script Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center gap-2">
                  {speakingLineIdx === null ? (
                    <button
                      type="button"
                      onClick={() => playDialogueFrom(0)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Play className="h-3.5 w-3.5" /> Speak Full Script
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopDialogue}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--rose)] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Square className="h-3.5 w-3.5" /> Stop & Save Offset
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {[0.75, 1, 1.25, 1.5, 2, 2.5].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSpeed(sp)}
                      className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                        speed === sp
                          ? "bg-[var(--accent)] text-white"
                          : "border border-[var(--border-subtle)]"
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Chapter / Timestamp Dialogue Jumps */}
              <div className="max-h-[300px] space-y-2 overflow-y-auto">
                {activeRecap.scriptJson.map((line, i) => (
                  <div
                    key={i}
                    onClick={() => {
                      setCurrentSec(line.startSec);
                      playDialogueFrom(i);
                    }}
                    className={`cursor-pointer rounded-xl border p-3 text-xs transition-colors ${
                      speakingLineIdx === i
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between font-bold text-[var(--accent)]">
                      <span>
                        {line.speaker} · {line.chapter}
                      </span>
                      <span className="font-mono-code">{line.startSec}s</span>
                    </div>
                    <p className="text-[var(--text-ink)]">{line.text}</p>
                  </div>
                ))}
              </div>

              {/* Timestamp Q&A */}
              <form
                onSubmit={handleAskTimestamp}
                className="space-y-2 border-t border-[var(--border-subtle)] pt-3"
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={qaText}
                    onChange={(e) => setQaText(e.target.value)}
                    placeholder={`Ask Nova about the segment at ${currentSec}s...`}
                    className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-white"
                  >
                    <Send className="h-3.5 w-3.5" /> Ask at {currentSec}s
                  </button>
                </div>
                {qaAnswer && (
                  <p className="rounded-xl bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-ink)]">
                    {qaAnswer}
                  </p>
                )}
              </form>
            </>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              Generate an audio recap above to listen, download for offline commuting, and ask
              timestamp-anchored questions.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
