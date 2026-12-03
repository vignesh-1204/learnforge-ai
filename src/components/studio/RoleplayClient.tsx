"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CheckCircle2, Loader2, Mic, Send, Theater, Volume2 } from "lucide-react";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface RoleplaySessionRow {
  id: string;
  studySetId: string | null;
  scenarioType: string;
  characterName: string;
  characterRole: string;
  difficulty: string;
  transcriptJson: Array<{ role: "user" | "character"; content: string; timestamp: string }>;
  status: string;
  score: number | null;
  feedbackJson: {
    score: number;
    strengths: string[];
    improvements: string[];
    summary: string;
  } | null;
}

export function RoleplayClient() {
  const qc = useQueryClient();
  const [studySetId, setStudySetId] = useState("");
  const [scenarioType, setScenarioType] = useState<
    | "clinical_interview"
    | "oral_exam"
    | "job_interview"
    | "customer_support"
    | "language_immersion"
    | "custom"
  >("oral_exam");
  const [characterName, setCharacterName] = useState("Prof. Eleanor Vance");
  const [characterRole, setCharacterRole] = useState("Oral Exam Examiner");
  const [difficulty, setDifficulty] = useState<"beginner" | "intermediate" | "advanced">(
    "intermediate"
  );
  const [starting, setStarting] = useState(false);

  const [activeId, setActiveId] = useState("");
  const [turnInput, setTurnInput] = useState("");
  const [sending, setSending] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: ws } = useQuery<{ studySets: Array<{ id: string; title: string }> }>({
    queryKey: ["workspace-roleplay"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const { data } = useQuery<{ sessions: RoleplaySessionRow[] }>({
    queryKey: ["roleplay-sessions"],
    queryFn: () => fetchJson("/api/roleplay", undefined, "Failed roleplay sessions"),
  });

  const effectiveActiveId = activeId || data?.sessions[0]?.id || "";
  const activeSession = (data?.sessions ?? []).find((s) => s.id === effectiveActiveId) ?? null;

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setStarting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/roleplay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_session",
          studySetId: studySetId || null,
          scenarioType,
          characterName,
          characterRole,
          difficulty,
        }),
      });
      const json = await parseJsonResponse<{ session: { id: string } }>(
        res,
        "Failed starting simulation"
      );
      setActiveId(json.session.id);
      await qc.invalidateQueries({ queryKey: ["roleplay-sessions"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not start roleplay");
    } finally {
      setStarting(false);
    }
  };

  const handleSendTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !turnInput.trim()) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/roleplay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_turn",
          sessionId: activeSession.id,
          message: turnInput.trim(),
        }),
      });
      await parseJsonResponse(res, "Failed sending turn");
      setTurnInput("");
      await qc.invalidateQueries({ queryKey: ["roleplay-sessions"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Turn failed");
    } finally {
      setSending(false);
    }
  };

  const handleComplete = async () => {
    if (!activeSession) return;
    setCompleting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/roleplay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete_session", sessionId: activeSession.id }),
      });
      await parseJsonResponse(res, "Failed completing simulation");
      await qc.invalidateQueries({ queryKey: ["roleplay-sessions"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Completion failed");
    } finally {
      setCompleting(false);
    }
  };

  const speakLine = (txt: string) => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(txt.slice(0, 600)));
    }
  };

  const startVoiceDictation = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setErrorMsg("Browser speech recognition unavailable; type your response directly.");
      return;
    }
    const r = new Rec();
    r.lang = "en-US";
    r.onresult = (evt) => {
      const t = evt.results[0]?.[0]?.transcript ?? "";
      if (t) setTurnInput((p) => (p ? `${p} ${t}` : t));
    };
    r.start();
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-[var(--text-ink)]">Roleplay Simulation Lab</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Practice oral exams, clinical interviews, technical defense, and language immersion with
          grounded scenario characters and rubric evaluation.
        </p>
      </header>

      <form
        onSubmit={handleStart}
        className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-6"
      >
        <select
          aria-label="Scenario Type"
          value={scenarioType}
          onChange={(e) =>
            setScenarioType(
              e.target.value as
                | "clinical_interview"
                | "oral_exam"
                | "job_interview"
                | "customer_support"
                | "language_immersion"
                | "custom"
            )
          }
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
        >
          <option value="oral_exam">Oral Exam</option>
          <option value="clinical_interview">Clinical Interview</option>
          <option value="job_interview">Technical Job Interview</option>
          <option value="customer_support">Customer / Triage Support</option>
          <option value="language_immersion">Language Immersion</option>
          <option value="custom">Custom Scenario</option>
        </select>

        <input
          type="text"
          required
          aria-label="Character Name"
          value={characterName}
          onChange={(e) => setCharacterName(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />

        <input
          type="text"
          required
          aria-label="Character Role"
          value={characterRole}
          onChange={(e) => setCharacterRole(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />

        <select
          aria-label="Difficulty"
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value as "beginner" | "intermediate" | "advanced")}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        >
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>

        <select
          aria-label="Study Set context"
          value={studySetId}
          onChange={(e) => setStudySetId(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        >
          <option value="">General Domain</option>
          {(ws?.studySets ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>

        <button
          type="submit"
          disabled={starting}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
        >
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Theater className="h-4 w-4" />}
          Start Roleplay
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
            Simulations ({data?.sessions.length ?? 0})
          </h2>
          {(data?.sessions ?? []).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveId(s.id)}
              className={`w-full rounded-xl p-3 text-left text-xs ${
                activeSession?.id === s.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <div>{s.characterName}</div>
              <div className="text-[11px] font-normal text-[var(--text-muted)] capitalize">
                {s.scenarioType.replace("_", " ")} · {s.status}
                {s.score !== null ? ` · ${s.score}/100` : ""}
              </div>
            </button>
          ))}
        </aside>

        <section className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          {activeSession ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text-ink)]">
                    {activeSession.characterName} — {activeSession.characterRole}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] capitalize">
                    {activeSession.scenarioType.replace("_", " ")} · {activeSession.difficulty}
                  </p>
                </div>
                {activeSession.status !== "completed" && (
                  <button
                    type="button"
                    disabled={completing}
                    onClick={handleComplete}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--emerald)] px-3.5 text-xs font-semibold text-white"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {completing ? "Evaluating..." : "Complete & Score"}
                  </button>
                )}
              </div>

              <div className="max-h-[380px] space-y-3 overflow-y-auto pr-1">
                {activeSession.transcriptJson.map((t, i) => (
                  <div
                    key={i}
                    className={`rounded-xl border p-3.5 text-sm ${
                      t.role === "user"
                        ? "ml-8 border-[var(--accent)]/30 bg-[var(--accent-soft)]/40"
                        : "mr-6 border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between text-[11px] font-bold uppercase text-[var(--text-muted)]">
                      <span>{t.role === "user" ? "You" : activeSession.characterName}</span>
                      <button
                        type="button"
                        onClick={() => speakLine(t.content)}
                        title="Speak dialogue"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="text-[var(--text-ink)]">{t.content}</p>
                  </div>
                ))}
              </div>

              {activeSession.feedbackJson && (
                <div className="rounded-2xl border border-[var(--emerald)]/30 bg-[var(--emerald-soft)] p-4 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-sm font-bold text-[var(--emerald)]">
                    <Award className="h-4 w-4" /> Simulation Score:{" "}
                    {activeSession.feedbackJson.score}/100
                  </div>
                  <p className="text-[var(--text-ink)]">{activeSession.feedbackJson.summary}</p>
                  <p className="text-[var(--emerald)]">
                    Strengths: {activeSession.feedbackJson.strengths.join("; ")}
                  </p>
                  <p className="text-[var(--amber)]">
                    Improvements: {activeSession.feedbackJson.improvements.join("; ")}
                  </p>
                </div>
              )}

              {activeSession.status !== "completed" && (
                <form onSubmit={handleSendTurn} className="flex gap-2">
                  <button
                    type="button"
                    onClick={startVoiceDictation}
                    aria-label="Speak response"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)]"
                  >
                    <Mic className="h-4 w-4" />
                  </button>
                  <input
                    type="text"
                    value={turnInput}
                    onChange={(e) => setTurnInput(e.target.value)}
                    placeholder="Respond in character..."
                    className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={sending || !turnInput.trim()}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Respond
                  </button>
                </form>
              )}
            </>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              Launch a scenario above to start speaking or writing through realistic practice turns.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
