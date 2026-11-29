"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileCheck2, GitCompare, Loader2, Plus } from "lucide-react";
import type { RubricCriterion } from "@/db/schema";

interface RubricRow {
  id: string;
  title: string;
  description: string;
  criteriaJson: RubricCriterion[];
  totalPoints: number;
}

interface AssignmentRow {
  id: string;
  title: string;
  rubricId: string | null;
  submissionType: string;
  versionNumber: number;
  parentAssignmentId: string | null;
  submissionText: string;
  isDemo: boolean;
  evaluationJson: {
    totalScore: number;
    maxScore: number;
    percentage: number;
    criteriaResults: Array<{
      criterionId: string;
      criterionName: string;
      awardedPoints: number;
      maxPoints: number;
      rationale: string;
    }>;
    inlineFeedback: Array<{ excerpt: string; comment: string; suggestion: string }>;
    overallSummary: string;
    disclaimer: string;
  } | null;
}

const DEFAULT_CRITERIA: RubricCriterion[] = [
  {
    id: "c1",
    name: "Thesis & Conceptual Accuracy",
    weight: 40,
    maxPoints: 40,
    levels: [{ label: "Exemplary", points: 40, description: "Clear, precise claims grounded in theory." }],
  },
  {
    id: "c2",
    name: "Quantitative & Source Evidence",
    weight: 35,
    maxPoints: 35,
    levels: [{ label: "Strong", points: 35, description: "Supports reasoning with data and citations." }],
  },
  {
    id: "c3",
    name: "Clarity & Organization",
    weight: 25,
    maxPoints: 25,
    levels: [{ label: "Proficient", points: 25, description: "Logical transitions and concise phrasing." }],
  },
];

export function GraderClient() {
  const qc = useQueryClient();
  const [rubricTitle, setRubricTitle] = useState("Analytical STEM & Essay Rubric");
  const [criteria, setCriteria] = useState<RubricCriterion[]>(DEFAULT_CRITERIA);
  const [savingRubric, setSavingRubric] = useState(false);

  const [selectedRubricId, setSelectedRubricId] = useState("");
  const [submissionTitle, setSubmissionTitle] = useState("Draft 1: Biochemical Pathways Essay");
  const [submissionType, setSubmissionType] = useState<"essay" | "problem_set" | "lab_report">(
    "essay"
  );
  const [submissionText, setSubmissionText] = useState("");
  const [parentId, setParentId] = useState<string | null>(null);
  const [grading, setGrading] = useState(false);
  const [activeAssignmentId, setActiveAssignmentId] = useState<string>("");
  const [comparePreviousId, setComparePreviousId] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data } = useQuery<{ rubrics: RubricRow[]; assignments: AssignmentRow[] }>({
    queryKey: ["grader-data"],
    queryFn: async () => {
      const res = await fetch("/api/grader");
      if (!res.ok) throw new Error("Failed loading grader workspace");
      return res.json();
    },
  });

  const effectiveRubricId = selectedRubricId || data?.rubrics[0]?.id || "";
  const effectiveAssignmentId = activeAssignmentId || data?.assignments[0]?.id || "";

  const handleSaveRubric = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRubric(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/grader", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_rubric",
          title: rubricTitle,
          criteria,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed saving rubric");
      setSelectedRubricId(json.rubric.id);
      await qc.invalidateQueries({ queryKey: ["grader-data"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed saving rubric");
    } finally {
      setSavingRubric(false);
    }
  };

  const handleGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveRubricId) {
      setErrorMsg("Save or select a rubric first.");
      return;
    }
    setGrading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/grader", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grade_submission",
          rubricId: effectiveRubricId,
          title: submissionTitle,
          submissionType,
          submissionText,
          parentAssignmentId: parentId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Grading failed");
      setActiveAssignmentId(json.assignment.id);
      if (parentId) setComparePreviousId(parentId);
      setParentId(null);
      await qc.invalidateQueries({ queryKey: ["grader-data"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Evaluation failed");
    } finally {
      setGrading(false);
    }
  };

  const activeAssignment =
    (data?.assignments ?? []).find((a) => a.id === effectiveAssignmentId) ?? null;
  const comparedAssignment =
    (data?.assignments ?? []).find((a) => a.id === comparePreviousId) ?? null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-[var(--text-ink)]">AI Assignment & Lab Grader</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Define weighted rubrics, evaluate essays, problem sets, or lab reports, annotate inline,
          and compare revisions side-by-side.
        </p>
      </header>

      {/* Non-dismissible Advisory Banner */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-[var(--amber)]/40 bg-[var(--amber-soft)] p-4 text-xs text-[var(--text-ink)]"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--amber)]" />
        <div>
          <strong className="font-bold">AI-Suggested Evaluation Disclaimer:</strong> All rubric
          scores and inline feedback generated here are formative AI study suggestions only and do
          not constitute authoritative institutional grades.
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Rubric Builder + Submission History */}
        <section className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleSaveRubric}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <h2 className="text-base font-bold text-[var(--text-ink)]">Rubric Builder</h2>
            <input
              type="text"
              required
              value={rubricTitle}
              onChange={(e) => setRubricTitle(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
            />
            {criteria.map((c, idx) => (
              <div key={c.id} className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={c.name}
                  onChange={(e) => {
                    const next = [...criteria];
                    next[idx] = { ...c, name: e.target.value };
                    setCriteria(next);
                  }}
                  className="col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={c.maxPoints}
                  onChange={(e) => {
                    const next = [...criteria];
                    next[idx] = { ...c, maxPoints: Number(e.target.value) };
                    setCriteria(next);
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                />
              </div>
            ))}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  setCriteria((prev) => [
                    ...prev,
                    {
                      id: `c-${prev.length + 1}`,
                      name: "Critical Analysis",
                      weight: 20,
                      maxPoints: 20,
                      levels: [{ label: "Target", points: 20, description: "Thorough evaluation." }],
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" /> Criterion
              </button>
              <button
                type="submit"
                disabled={savingRubric}
                className="flex-1 rounded-xl bg-[var(--accent)] py-2 text-xs font-semibold text-white"
              >
                {savingRubric ? "Saving..." : "Save Rubric"}
              </button>
            </div>
          </form>

          {/* Past Graded Submissions */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Evaluated Submissions ({data?.assignments.length ?? 0})
            </h2>
            {(data?.assignments ?? []).map((a) => (
              <div
                key={a.id}
                className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                  activeAssignment?.id === a.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                    : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveAssignmentId(a.id)}
                  className="min-w-0 flex-1 text-left font-semibold text-[var(--text-ink)]"
                >
                  {a.title} (v{a.versionNumber}) — {a.evaluationJson?.percentage ?? 0}%
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setParentId(a.id);
                    setSubmissionTitle(a.title);
                    setSubmissionText(a.submissionText);
                    setComparePreviousId(a.id);
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold"
                >
                  Revise
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Submission Form + Results / Version Diff */}
        <section className="lg:col-span-7 space-y-5">
          <form
            onSubmit={handleGrade}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-ink)]">
              <FileCheck2 className="h-4 w-4 text-[var(--accent)]" />
              {parentId ? "Submit Revised Draft" : "Submit Work for Rubric Evaluation"}
            </h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <select
                aria-label="Select Rubric"
                value={effectiveRubricId}
                onChange={(e) => setSelectedRubricId(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
              >
                <option value="">Choose Rubric...</option>
                {(data?.rubrics ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.totalPoints} pts)
                  </option>
                ))}
              </select>
              <select
                aria-label="Submission Type"
                value={submissionType}
                onChange={(e) =>
                  setSubmissionType(e.target.value as "essay" | "problem_set" | "lab_report")
                }
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold"
              >
                <option value="essay">Essay</option>
                <option value="problem_set">Problem Set</option>
                <option value="lab_report">Lab Report</option>
              </select>
              <input
                type="text"
                required
                value={submissionTitle}
                onChange={(e) => setSubmissionTitle(e.target.value)}
                placeholder="Assignment title..."
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
              />
            </div>

            <textarea
              rows={7}
              required
              minLength={20}
              value={submissionText}
              onChange={(e) => setSubmissionText(e.target.value)}
              placeholder="Paste your essay, problem set solution, or lab report text (minimum 20 characters)..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
            />

            <button
              type="submit"
              disabled={grading || !effectiveRubricId}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {grading && <Loader2 className="h-4 w-4 animate-spin" />}
              Evaluate Against Rubric
            </button>
          </form>

          {activeAssignment?.evaluationJson && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h3 className="text-lg font-bold text-[var(--text-ink)]">
                    {activeAssignment.title} · v{activeAssignment.versionNumber}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    {activeAssignment.evaluationJson.disclaimer}
                  </p>
                </div>
                <span className="rounded-xl bg-[var(--accent-soft)] px-3 py-1.5 text-sm font-bold text-[var(--accent)]">
                  {activeAssignment.evaluationJson.totalScore}/
                  {activeAssignment.evaluationJson.maxScore} (
                  {activeAssignment.evaluationJson.percentage}%)
                </span>
              </div>

              <p className="text-sm text-[var(--text-ink)]">
                {activeAssignment.evaluationJson.overallSummary}
              </p>

              <div className="space-y-2">
                {activeAssignment.evaluationJson.criteriaResults.map((c) => (
                  <div
                    key={c.criterionId}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span>{c.criterionName}</span>
                      <span className="text-[var(--accent)]">
                        {c.awardedPoints} / {c.maxPoints} pts
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--text-muted)]">{c.rationale}</p>
                  </div>
                ))}
              </div>

              {comparedAssignment && comparedAssignment.id !== activeAssignment.id && (
                <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <GitCompare className="h-4 w-4" />
                    Version Comparison (v{comparedAssignment.versionNumber} vs v
                    {activeAssignment.versionNumber})
                  </h4>
                  <div className="grid gap-3 sm:grid-cols-2 text-xs">
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                      <div className="mb-1 font-bold text-[var(--text-muted)]">
                        Previous Draft ({comparedAssignment.evaluationJson?.percentage ?? 0}%)
                      </div>
                      <p className="whitespace-pre-wrap">{comparedAssignment.submissionText}</p>
                    </div>
                    <div className="rounded-xl border border-[var(--emerald)]/30 bg-[var(--emerald-soft)]/30 p-3">
                      <div className="mb-1 font-bold text-[var(--emerald)]">
                        Revised Draft ({activeAssignment.evaluationJson.percentage}%)
                      </div>
                      <p className="whitespace-pre-wrap">{activeAssignment.submissionText}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
