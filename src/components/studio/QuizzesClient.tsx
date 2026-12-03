"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { CitationRef } from "@/db/schema";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface QuestionRow {
  id: string;
  quizId: string;
  questionType: "mcq" | "true_false" | "short_answer" | "fill_blank";
  sectionTitle: string;
  topic: string;
  difficulty: number;
  prompt: string;
  optionsJson: string[];
  correctAnswer: string;
  explanation: string;
  citationsJson: CitationRef[];
  verificationStatus: "ai_generated" | "pending_review" | "expert_verified";
}

interface QuizRow {
  id: string;
  studySetId: string;
  title: string;
  mode: "practice" | "timed_exam" | "adaptive";
  timeLimitSec: number | null;
  sectionsJson: Array<{ id: string; title: string; timeLimitSec?: number }>;
  createdAt: string;
}

interface QuizzesResponse {
  quizzes: QuizRow[];
  questions: QuestionRow[];
  attempts: Array<{
    id: string;
    quizId: string;
    scorePct: number;
    correctCount: number;
    totalCount: number;
    weakTopicsJson: string[];
    completedAt: string;
  }>;
}

interface AttemptSubmitResponse {
  attemptId: string;
  scorePct: number;
  correctCount: number;
  totalCount: number;
  weakTopics: string[];
  recommendations: string;
  results: Array<{
    questionId: string;
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    explanation: string;
    citations: CitationRef[];
    topic: string;
    verificationStatus: string;
  }>;
}

export function QuizzesClient() {
  const qc = useQueryClient();
  const [studySetId, setStudySetId] = useState("");
  const [quizTitle, setQuizTitle] = useState("");
  const [mode, setMode] = useState<"practice" | "timed_exam" | "adaptive">("practice");
  const [count, setCount] = useState(5);
  const [generating, setGenerating] = useState(false);

  const [selectedQuizId, setSelectedQuizId] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [elapsedMap, setElapsedMap] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<AttemptSubmitResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: ws } = useQuery<{ studySets: Array<{ id: string; title: string }> }>({
    queryKey: ["workspace-sets-quizzes"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const { data, isLoading } = useQuery<QuizzesResponse>({
    queryKey: ["quizzes-studio"],
    queryFn: () => fetchJson("/api/quizzes", undefined, "Failed loading quizzes"),
  });

  const effectiveStudySetId = studySetId || ws?.studySets[0]?.id || "";
  const effectiveQuizId = selectedQuizId || data?.quizzes[0]?.id || "";

  const activeQuiz = useMemo(
    () => data?.quizzes.find((q) => q.id === effectiveQuizId) ?? null,
    [data?.quizzes, effectiveQuizId]
  );

  const activeQuestions = useMemo(
    () => (data?.questions ?? []).filter((q) => q.quizId === activeQuiz?.id),
    [data?.questions, activeQuiz?.id]
  );

  const quizElapsedSec = activeQuiz ? (elapsedMap[activeQuiz.id] ?? 0) : 0;
  const remainingSec =
    activeQuiz?.timeLimitSec != null
      ? Math.max(0, activeQuiz.timeLimitSec - quizElapsedSec)
      : null;

  useEffect(() => {
    if (!activeQuiz?.id || activeQuiz.timeLimitSec == null || submissionResult) return;
    const quizId = activeQuiz.id;
    const limit = activeQuiz.timeLimitSec;
    const id = setInterval(() => {
      setElapsedMap((prev) => {
        const nextVal = (prev[quizId] ?? 0) + 1;
        if (nextVal > limit) return prev;
        return { ...prev, [quizId]: nextVal };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [activeQuiz?.id, activeQuiz?.timeLimitSec, submissionResult]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveStudySetId) {
      setErrorMsg("Select or create a Study Set first.");
      return;
    }
    setGenerating(true);
    setErrorMsg(null);
    setSubmissionResult(null);
    try {
      const res = await fetch("/api/quizzes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_quiz",
          studySetId: effectiveStudySetId,
          title: quizTitle.trim() || undefined,
          mode,
          count,
        }),
      });
      const json = await parseJsonResponse<{ quiz: { id: string } }>(res, "Quiz generation failed");
      setQuizTitle("");
      setAnswers({});
      setFlaggedIds([]);
      setSelectedQuizId(json.quiz.id);
      await qc.invalidateQueries({ queryKey: ["quizzes-studio"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed generating quiz");
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = async () => {
    if (!activeQuiz) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const elapsed =
        activeQuiz.timeLimitSec && remainingSec !== null
          ? Math.max(5, activeQuiz.timeLimitSec - remainingSec)
          : 45;
      const res = await fetch("/api/quizzes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_attempt",
          quizId: activeQuiz.id,
          answers,
          flaggedIds,
          durationSec: elapsed,
        }),
      });
      const json = await parseJsonResponse<AttemptSubmitResponse>(res, "Submission failed");
      setSubmissionResult(json);
      await qc.invalidateQueries({ queryKey: ["quizzes-studio"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed submitting quiz");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyStatus = async (
    questionId: string,
    verificationStatus: "ai_generated" | "pending_review" | "expert_verified"
  ) => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/quizzes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "moderate_question",
          questionId,
          verificationStatus,
        }),
      });
      await parseJsonResponse(res, "Failed updating verification status");
      await qc.invalidateQueries({ queryKey: ["quizzes-studio"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Verification update failed");
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-[var(--text-ink)]">Quizzes & Exam Simulators</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Generate mixed-format practice assessments, timed exam simulations with section timers,
          gap analysis, verified citations, and question verification workflows.
        </p>
      </header>

      {/* Generator Bar */}
      <form
        onSubmit={handleGenerate}
        className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-5"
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
          placeholder="Assessment title (optional)"
          value={quizTitle}
          onChange={(e) => setQuizTitle(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />

        <select
          aria-label="Quiz Mode"
          value={mode}
          onChange={(e) => setMode(e.target.value as "practice" | "timed_exam" | "adaptive")}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
        >
          <option value="practice">Practice Quiz</option>
          <option value="timed_exam">Timed Exam Simulator</option>
          <option value="adaptive">Adaptive Difficulty</option>
        </select>

        <input
          type="number"
          min={2}
          max={20}
          aria-label="Number of questions"
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />

        <button
          type="submit"
          disabled={generating || !effectiveStudySetId}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white disabled:opacity-50"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Generate Quiz
        </button>
      </form>

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Quiz History & Past Attempts */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Saved Quizzes ({data?.quizzes.length ?? 0})
            </h2>
            {isLoading ? (
              <p className="text-xs text-[var(--text-muted)]">Loading...</p>
            ) : (
              <div className="space-y-1.5">
                {(data?.quizzes ?? []).map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setSelectedQuizId(q.id);
                      setAnswers({});
                      setFlaggedIds([]);
                      setSubmissionResult(null);
                    }}
                    className={`w-full rounded-xl p-2.5 text-left text-xs ${
                      activeQuiz?.id === q.id
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                        : "hover:bg-[var(--bg-elevated)]"
                    }`}
                  >
                    <div>{q.title}</div>
                    <div className="text-[11px] font-normal text-[var(--text-muted)] capitalize">
                      {q.mode.replace("_", " ")}
                      {q.timeLimitSec ? ` · ${Math.round(q.timeLimitSec / 60)}m timer` : ""}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {(data?.attempts ?? []).length > 0 && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Recent Attempts
              </h2>
              <ul className="space-y-1.5 text-xs">
                {data!.attempts.slice(0, 6).map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between rounded-lg bg-[var(--bg-canvas)] px-2.5 py-1.5"
                  >
                    <span>
                      {a.correctCount}/{a.totalCount}
                    </span>
                    <span className="font-bold text-[var(--accent)]">{a.scorePct}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        {/* Active Quiz Runner */}
        <section className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-5">
          {activeQuiz ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text-ink)]">{activeQuiz.title}</h2>
                  <p className="text-xs text-[var(--text-muted)] capitalize">
                    {activeQuiz.mode.replace("_", " ")} · {activeQuestions.length} question(s) ·
                    Flagged: {flaggedIds.length}
                  </p>
                </div>

                {remainingSec !== null && (
                  <div className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--amber-soft)] px-3 py-1.5 font-mono-code text-xs font-bold text-[var(--amber)]">
                    <Clock className="h-4 w-4" />
                    {Math.floor(remainingSec / 60)}:{String(remainingSec % 60).padStart(2, "0")}
                  </div>
                )}
              </div>

              {submissionResult && (
                <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-bold text-[var(--text-ink)]">
                      Score: {submissionResult.scorePct}% ({submissionResult.correctCount}/
                      {submissionResult.totalCount})
                    </span>
                    {submissionResult.weakTopics.length > 0 && (
                      <span className="rounded-full bg-[var(--amber-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--amber)]">
                        Weak Topics: {submissionResult.weakTopics.join(", ")}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-ink)]">{submissionResult.recommendations}</p>
                </div>
              )}

              <div className="space-y-4">
                {activeQuestions.map((q, idx) => {
                  const resItem = submissionResult?.results.find((r) => r.questionId === q.id);
                  const flagged = flaggedIds.includes(q.id);

                  return (
                    <div
                      key={q.id}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-[var(--text-ink)]">
                            Q{idx + 1} · {q.questionType.replace("_", " ").toUpperCase()}
                          </span>
                          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                            {q.topic} (Diff {q.difficulty}/5)
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              q.verificationStatus === "expert_verified"
                                ? "bg-[var(--emerald-soft)] text-[var(--emerald)]"
                                : "bg-[var(--amber-soft)] text-[var(--amber)]"
                            }`}
                          >
                            <ShieldCheck className="h-3 w-3" />
                            {q.verificationStatus.replace("_", " ")}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setFlaggedIds((prev) =>
                                prev.includes(q.id)
                                  ? prev.filter((x) => x !== q.id)
                                  : [...prev, q.id]
                              )
                            }
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                              flagged
                                ? "bg-[var(--amber-soft)] text-[var(--amber)]"
                                : "border border-[var(--border-subtle)]"
                            }`}
                          >
                            <Flag className="h-3 w-3" /> {flagged ? "Flagged" : "Flag"}
                          </button>
                          {q.verificationStatus !== "expert_verified" && (
                            <button
                              type="button"
                              onClick={() => handleVerifyStatus(q.id, "pending_review")}
                              className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px]"
                            >
                              Request Review
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-sm font-semibold text-[var(--text-ink)]">{q.prompt}</p>

                      {q.questionType === "mcq" || q.questionType === "true_false" ? (
                        <div className="space-y-1.5">
                          {(q.optionsJson.length > 0 ? q.optionsJson : ["True", "False"]).map(
                            (opt) => (
                              <label
                                key={opt}
                                className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs hover:border-[var(--accent)]"
                              >
                                <input
                                  type="radio"
                                  name={`q-${q.id}`}
                                  checked={answers[q.id] === opt}
                                  onChange={() => setAnswers((a) => ({ ...a, [q.id]: opt }))}
                                />
                                <span>{opt}</span>
                              </label>
                            )
                          )}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={answers[q.id] ?? ""}
                          onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                          placeholder={
                            q.questionType === "fill_blank"
                              ? "Fill in the missing term..."
                              : "Write your concise explanation..."
                          }
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                        />
                      )}

                      {resItem && (
                        <div
                          className={`rounded-xl p-3 text-xs ${
                            resItem.isCorrect
                              ? "bg-[var(--emerald-soft)] text-[var(--emerald)]"
                              : "bg-[var(--rose-soft)] text-[var(--rose)]"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-bold">
                            {resItem.isCorrect ? (
                              <CheckCircle2 className="h-4 w-4" />
                            ) : (
                              <XCircle className="h-4 w-4" />
                            )}
                            {resItem.isCorrect
                              ? "Correct"
                              : `Expected: ${resItem.correctAnswer}`}
                          </div>
                          <p className="mt-1 text-[var(--text-ink)]">{resItem.explanation}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={submitting || activeQuestions.length === 0}
                onClick={handleSubmit}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Submit Assessment
              </button>
            </>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              Generate a quiz above to begin practicing with instant citation-grounded grading.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
