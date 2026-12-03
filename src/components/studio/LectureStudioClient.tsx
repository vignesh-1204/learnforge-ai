"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Loader2,
  MessageSquare,
  Mic,
  MonitorSpeaker,
  Plus,
  Send,
  Square,
} from "lucide-react";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface StudySetOption {
  id: string;
  title: string;
}

interface TranscriptSegment {
  startSec: number;
  endSec: number;
  text: string;
}

export function LectureStudioClient() {
  const { data: ws } = useQuery<{ studySets: StudySetOption[] }>({
    queryKey: ["workspace-sets-lecture"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const [studySetId, setStudySetId] = useState("");
  const [lectureTitle, setLectureTitle] = useState("Live Lecture Notes");
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [captureSource, setCaptureSource] = useState<"mic" | "tab">("mic");
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [liveBullets, setLiveBullets] = useState<string[]>([]);
  const [keyTerms, setKeyTerms] = useState<string[]>([]);
  const [manualLine, setManualLine] = useState("");
  const [qaPrompt, setQaPrompt] = useState("");
  const [qaReply, setQaReply] = useState<string | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizedResult, setFinalizedResult] = useState<{
    noteId: string;
    deckId: string;
    quizId: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const effectiveStudySetId = studySetId || ws?.studySets[0]?.id || "";

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const structureTextChunk = async (text: string, sec: number) => {
    if (!text.trim()) return;
    try {
      const res = await fetch("/api/lectures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "structure_live_chunk",
          text: text.trim(),
          elapsedSec: sec,
        }),
      });
      const json = await parseJsonResponse<{ bullets?: string[]; keyTerms?: string[] }>(
        res,
        "Failed structuring lecture segment"
      );
      setLiveBullets((prev) => [...prev, ...(json.bullets ?? [])]);
      setKeyTerms((prev) => Array.from(new Set([...prev, ...(json.keyTerms ?? [])])));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed structuring lecture segment");
    }
  };

  const appendSegment = async (text: string) => {
    const startSec = elapsedSec;
    const endSec = elapsedSec + 10;
    const seg: TranscriptSegment = { startSec, endSec, text: text.trim() };
    setSegments((prev) => [...prev, seg]);
    await structureTextChunk(text, startSec);
  };

  const startRecording = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const stream =
        captureSource === "tab"
          ? await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
          : await navigator.mediaDevices.getUserMedia({ audio: true });

      streamRef.current = stream;
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        setStatusMsg(
          "Tab captured without an audio track — use manual dictation or SpeechRecognition below."
        );
      } else if (typeof MediaRecorder !== "undefined") {
        const audioStream = new MediaStream(audioTracks);
        const mr = new MediaRecorder(audioStream);
        recorderRef.current = mr;
        mr.ondataavailable = async (evt) => {
          if (evt.data.size > 0) {
            try {
              const fd = new FormData();
              fd.append("audio", evt.data, "chunk.webm");
              const res = await fetch("/api/lectures", { method: "POST", body: fd });
              const json = await parseJsonResponse<{ transcript?: string }>(
                res,
                "Audio chunk transcription failed"
              );
              if (json.transcript) {
                await appendSegment(json.transcript);
              }
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : "Audio transcription failed");
            }
          }
        };
        mr.start(6000);
      }

      setRecording(true);
      timerRef.current = setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Audio capture permission denied or unavailable: ${err.message}. You can still add transcript segments manually below.`
          : "Audio capture unavailable; add transcript segments manually below."
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setRecording(false);
    setStatusMsg("Capture paused. Review notes or finalize into your Study Set.");
  };

  const handleMidLectureQa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qaPrompt.trim()) return;
    setErrorMsg(null);
    try {
      const ctx = segments.map((s) => `[${s.startSec}s] ${s.text}`).join("\n");
      const res = await fetch("/api/lectures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mid_lecture_qa",
          question: qaPrompt.trim(),
          transcriptContext: ctx || manualLine || "No lecture transcript captured yet.",
        }),
      });
      const json = await parseJsonResponse<{ answer: string }>(res, "Mid-lecture Q&A failed");
      setQaReply(json.answer);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Mid-lecture Q&A failed");
    }
  };

  const handleFinalize = async () => {
    if (!effectiveStudySetId) {
      setErrorMsg("Select or create a Study Set on the Dashboard first.");
      return;
    }
    if (segments.length === 0) {
      setErrorMsg("Add or record at least one transcript segment before finalizing.");
      return;
    }
    setFinalizing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/lectures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "finalize_lecture",
          studySetId: effectiveStudySetId,
          title: lectureTitle.trim() || "Live Lecture Recording",
          segments,
        }),
      });
      const json = await parseJsonResponse<{ noteId: string; deckId: string; quizId: string }>(
        res,
        "Failed finalizing lecture"
      );
      setFinalizedResult({
        noteId: json.noteId,
        deckId: json.deckId,
        quizId: json.quizId,
      });
      setStatusMsg("Lecture saved to Study Set with summary notes, flashcards, and quiz!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Finalize error");
    } finally {
      setFinalizing(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)]">Live Lecture Studio</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Capture mic or browser tab audio, structure real-time bullet notes & key terms, ask
            mid-lecture questions, and auto-generate notes, decks, and quizzes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Target Study Set"
            value={effectiveStudySetId}
            onChange={(e) => setStudySetId(e.target.value)}
            className="min-h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
          >
            {(ws?.studySets ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label="Lecture Title"
            value={lectureTitle}
            onChange={(e) => setLectureTitle(e.target.value)}
            className="min-h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm font-medium"
          />
        </div>
      </header>

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2.5 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="rounded-xl bg-[var(--emerald-soft)] px-4 py-2.5 text-xs text-[var(--emerald)]">
          {statusMsg}
        </div>
      )}

      {/* Recorder Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setCaptureSource("mic")}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold ${
              captureSource === "mic"
                ? "bg-[var(--accent)] text-white"
                : "border border-[var(--border-subtle)]"
            }`}
          >
            <Mic className="h-4 w-4" /> Microphone
          </button>
          <button
            type="button"
            onClick={() => setCaptureSource("tab")}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold ${
              captureSource === "tab"
                ? "bg-[var(--accent)] text-white"
                : "border border-[var(--border-subtle)]"
            }`}
          >
            <MonitorSpeaker className="h-4 w-4" /> Browser Tab Audio
          </button>

          <span className="font-mono-code rounded-lg bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-bold">
            {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, "0")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!recording ? (
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--rose)] px-4 py-2 text-sm font-semibold text-white"
            >
              <Mic className="h-4 w-4" /> Start Live Capture
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--text-ink)] px-4 py-2 text-sm font-semibold text-[var(--bg-canvas)]"
            >
              <Square className="h-4 w-4" /> Stop Capture
            </button>
          )}

          <button
            type="button"
            disabled={finalizing || segments.length === 0}
            onClick={handleFinalize}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--emerald)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {finalizing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Finalize & Generate Materials
          </button>
        </div>
      </div>

      {finalizedResult && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--emerald)]/30 bg-[var(--emerald-soft)] p-4 text-xs font-semibold text-[var(--emerald)]">
          <span>Generated Post-Lecture Summary, Flashcard Deck & Quiz:</span>
          <Link href={`/study-sets/${effectiveStudySetId}`} className="underline">
            Open Study Set
          </Link>
          <Link href="/flashcards" className="underline">
            Study Flashcards
          </Link>
          <Link href="/quizzes" className="underline">
            Take Post-Lecture Quiz
          </Link>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Transcript Stream + Manual Input */}
        <section className="lg:col-span-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <h2 className="text-base font-bold text-[var(--text-ink)]">Timestamped Transcript</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!manualLine.trim()) return;
              const txt = manualLine.trim();
              setManualLine("");
              await appendSegment(txt);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={manualLine}
              onChange={(e) => setManualLine(e.target.value)}
              placeholder="Append live spoken sentence or dictation segment..."
              className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </form>

          <div className="max-h-[340px] space-y-2 overflow-y-auto">
            {segments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Start live recording or type a spoken lecture segment above to watch structured
                notes appear automatically.
              </p>
            ) : (
              segments.map((s, i) => (
                <div
                  key={i}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                >
                  <span className="mr-2 font-mono-code font-bold text-[var(--accent)]">
                    [{Math.floor(s.startSec / 60)}:{String(s.startSec % 60).padStart(2, "0")}]
                  </span>
                  <span className="text-[var(--text-ink)]">{s.text}</span>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Live Structured Notes + Mid-Lecture Q&A */}
        <section className="lg:col-span-6 space-y-5">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-base font-bold text-[var(--text-ink)]">
              Real-Time Structured Notes & Key Terms
            </h2>
            {keyTerms.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {keyTerms.map((term) => (
                  <span
                    key={term}
                    className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]"
                  >
                    {term}
                  </span>
                ))}
              </div>
            )}
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-[var(--text-ink)]">
              {liveBullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
              {liveBullets.length === 0 && (
                <li className="list-none text-xs text-[var(--text-muted)]">
                  Waiting for transcript segments to synthesize bullet points...
                </li>
              )}
            </ul>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
              <MessageSquare className="h-4 w-4 text-[var(--accent)]" />
              Mid-Lecture Q&A
            </h2>
            <form onSubmit={handleMidLectureQa} className="flex gap-2">
              <input
                type="text"
                value={qaPrompt}
                onChange={(e) => setQaPrompt(e.target.value)}
                placeholder="Ask what the lecturer meant a minute ago..."
                className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-white"
              >
                <Send className="h-3.5 w-3.5" /> Ask
              </button>
            </form>
            {qaReply && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs leading-relaxed text-[var(--text-ink)]">
                {qaReply}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
