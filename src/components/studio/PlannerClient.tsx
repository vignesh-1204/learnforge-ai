"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Award,
  CalendarDays,
  CheckCircle2,
  Flame,
  Loader2,
  Plus,
  Target,
  Trophy,
} from "lucide-react";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface PlannerResponse {
  plans: Array<{
    id: string;
    title: string;
    examDate: string | null;
    dailyMinutes: number;
    syllabusJson: Array<{ id: string; topic: string; completed: boolean; priority: string }>;
  }>;
  events: Array<{
    id: string;
    title: string;
    eventType: string;
    startAt: string;
    endAt: string;
    topic: string;
    priority: string;
    completed: boolean;
  }>;
  achievements: Array<{ id: string; badgeKey: string; title: string; unlockedAt: string }>;
  profile: { xp: number; streakDays: number; studyGoal: string } | null;
  weakTopics: Array<{ id: string; label: string; masteryPct: number }>;
  readiness: {
    readinessScore: number;
    formula: string;
    factors: {
      avgFsrsRetrievabilityPct: number;
      recentQuizAccuracyPct: number;
      syllabusCompletionPct: number;
      topicMasteryPct: number;
    };
    evidenceCounts: {
      cardsTracked: number;
      quizAttempts: number;
      syllabusCompleted: number;
      syllabusTotal: number;
      conceptsTracked: number;
    };
    disclaimer: string;
  };
}

export function PlannerClient() {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [studySetId, setStudySetId] = useState("");
  const [examDate, setExamDate] = useState("");
  const [dailyMinutes, setDailyMinutes] = useState(45);
  const [topicsInput, setTopicsInput] = useState("Core Concepts, Problem Sets, Mock Exam Review");
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: ws } = useQuery<{ studySets: Array<{ id: string; title: string }> }>({
    queryKey: ["workspace-planner"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const { data, isLoading } = useQuery<PlannerResponse>({
    queryKey: ["planner-data"],
    queryFn: () => fetchJson("/api/planner", undefined, "Failed planner load"),
  });

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const topics = topicsInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await fetch("/api/planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_plan",
          studySetId: studySetId || null,
          title: title.trim(),
          examDate: examDate || null,
          dailyMinutes,
          topics,
        }),
      });
      await parseJsonResponse(res, "Failed creating study plan");
      setTitle("");
      await qc.invalidateQueries({ queryKey: ["planner-data"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed creating study plan");
    } finally {
      setCreating(false);
    }
  };

  const runPlannerMutation = async (payload: Record<string, unknown>, fallbackErr: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await parseJsonResponse(res, fallbackErr);
      await qc.invalidateQueries({ queryKey: ["planner-data"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : fallbackErr);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)]">
            Study Planner & Mastery Insights
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Schedule exam blocks, track syllabus completion, catch weak concepts, and monitor
            transparent Exam Readiness.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent)]">
            <Trophy className="h-4 w-4" /> {data?.profile?.xp ?? 0} XP
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--amber-soft)] px-3 py-1.5 text-xs font-bold text-[var(--amber)]">
            <Flame className="h-4 w-4" /> {data?.profile?.streakDays ?? 0}d Streak
          </span>
        </div>
      </header>

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] p-3 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}

      {/* Transparent Exam Readiness Indicator */}
      {data?.readiness && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
                <Target className="h-5 w-5 text-[var(--accent)]" />
                Exam Readiness Indicator
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">{data.readiness.disclaimer}</p>
            </div>
            <span className="rounded-2xl bg-[var(--accent-soft)] px-4 py-2 text-2xl font-extrabold text-[var(--accent)]">
              {data.readiness.readinessScore}%
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-xl bg-[var(--bg-canvas)] p-3">
              <div className="text-[var(--text-muted)]">FSRS Retrievability (40%)</div>
              <div className="mt-1 text-sm font-bold">
                {data.readiness.factors.avgFsrsRetrievabilityPct}% ({data.readiness.evidenceCounts.cardsTracked} cards)
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-canvas)] p-3">
              <div className="text-[var(--text-muted)]">Quiz Accuracy (30%)</div>
              <div className="mt-1 text-sm font-bold">
                {data.readiness.factors.recentQuizAccuracyPct}% ({data.readiness.evidenceCounts.quizAttempts} runs)
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-canvas)] p-3">
              <div className="text-[var(--text-muted)]">Syllabus Completion (15%)</div>
              <div className="mt-1 text-sm font-bold">
                {data.readiness.factors.syllabusCompletionPct}% ({data.readiness.evidenceCounts.syllabusCompleted}/{data.readiness.evidenceCounts.syllabusTotal})
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-canvas)] p-3">
              <div className="text-[var(--text-muted)]">Concept Mastery (15%)</div>
              <div className="mt-1 text-sm font-bold">
                {data.readiness.factors.topicMasteryPct}% ({data.readiness.evidenceCounts.conceptsTracked} nodes)
              </div>
            </div>
          </div>

          <p className="text-[11px] font-mono-code text-[var(--text-muted)]">
            Formula: {data.readiness.formula}
          </p>
        </section>
      )}

      {/* Plan Generator */}
      <form
        onSubmit={handleCreatePlan}
        className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-6"
      >
        <input
          type="text"
          required
          placeholder="Exam or Course Plan Title..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="sm:col-span-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
        />
        <select
          aria-label="Study Set"
          value={studySetId}
          onChange={(e) => setStudySetId(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        >
          <option value="">General Plan</option>
          {(ws?.studySets ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Exam Date"
          value={examDate}
          onChange={(e) => setExamDate(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />
        <input
          type="number"
          min={15}
          max={360}
          aria-label="Daily study minutes"
          value={dailyMinutes}
          onChange={(e) => setDailyMinutes(Number(e.target.value))}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />
        <button
          type="submit"
          disabled={creating}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white"
        >
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Create Plan
        </button>
        <input
          type="text"
          placeholder="Comma-separated syllabus topics..."
          value={topicsInput}
          onChange={(e) => setTopicsInput(e.target.value)}
          className="sm:col-span-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
        />
      </form>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Scheduled Study Blocks */}
        <section className="lg:col-span-7 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
            <CalendarDays className="h-4 w-4 text-[var(--accent)]" />
            Scheduled Study Blocks ({data?.events.length ?? 0})
          </h2>
          {isLoading ? (
            <p className="text-xs text-[var(--text-muted)]">Loading schedule...</p>
          ) : (data?.events ?? []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Create a study plan above to populate daily study blocks and exam milestones.
            </p>
          ) : (
            <ul className="space-y-2">
              {data!.events.map((ev) => (
                <li
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                >
                  <div>
                    <div className={`font-semibold ${ev.completed ? "line-through opacity-60" : ""}`}>
                      {ev.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {new Date(ev.startAt).toLocaleString()} · {ev.eventType.replace("_", " ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const start = new Date(new Date(ev.startAt).getTime() + 86_400_000);
                        const end = new Date(new Date(ev.endAt).getTime() + 86_400_000);
                        await runPlannerMutation(
                          {
                            action: "reschedule_event",
                            eventId: ev.id,
                            startAt: start.toISOString(),
                            endAt: end.toISOString(),
                          },
                          "Failed rescheduling block"
                        );
                      }}
                      className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 font-semibold"
                    >
                      +1 Day
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await runPlannerMutation(
                          { action: "toggle_event_complete", eventId: ev.id },
                          "Failed updating study block"
                        );
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                        ev.completed
                          ? "bg-[var(--emerald-soft)] text-[var(--emerald)]"
                          : "bg-[var(--accent)] text-white"
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {ev.completed ? "Done" : "Mark Done"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Syllabus Checklists + Weak Topics + Achievements */}
        <aside className="lg:col-span-5 space-y-5">
          {(data?.plans ?? []).map((plan) => (
            <div
              key={plan.id}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2.5"
            >
              <h3 className="text-sm font-bold text-[var(--text-ink)]">
                {plan.title} · Checklist
              </h3>
              <ul className="space-y-1.5">
                {plan.syllabusJson.map((item) => (
                  <li key={item.id}>
                    <label className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={item.completed}
                        onChange={async () => {
                          await runPlannerMutation(
                            {
                              action: "toggle_syllabus_item",
                              planId: plan.id,
                              itemId: item.id,
                            },
                            "Failed updating syllabus item"
                          );
                        }}
                      />
                      <span className={item.completed ? "line-through text-[var(--text-muted)]" : ""}>
                        {item.topic}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-ink)]">
              <AlertTriangle className="h-4 w-4 text-[var(--amber)]" />
              Weak Topic Alerts ({data?.weakTopics.length ?? 0})
            </h3>
            {(data?.weakTopics ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No flagged weak concepts right now.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {data!.weakTopics.map((wt) => (
                  <li
                    key={wt.id}
                    className="flex justify-between rounded-lg bg-[var(--amber-soft)] px-2.5 py-1.5"
                  >
                    <span className="font-semibold text-[var(--text-ink)]">{wt.label}</span>
                    <span className="font-bold text-[var(--amber)]">{Math.round(wt.masteryPct)}%</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-ink)]">
              <Award className="h-4 w-4 text-[var(--emerald)]" />
              Achievements ({data?.achievements.length ?? 0})
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {(data?.achievements ?? []).map((ach) => (
                <span
                  key={ach.id}
                  className="rounded-full bg-[var(--emerald-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--emerald)]"
                >
                  {ach.title}
                </span>
              ))}
              {(data?.achievements ?? []).length === 0 && (
                <p className="text-xs text-[var(--text-muted)]">
                  Complete study sessions, quizzes, and reviews to unlock badges.
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
