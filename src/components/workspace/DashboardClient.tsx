"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";
import {
  BookOpen,
  Flame,
  FolderPlus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Trophy,
} from "lucide-react";

interface WorkspaceResponse {
  profile: { xp: number; streakDays: number; studyGoal: string } | null;
  courses: Array<{
    id: string;
    title: string;
    code: string;
    term: string;
    colorToken: string;
    isFavorite: boolean;
  }>;
  folders: Array<{ id: string; name: string; courseId: string | null }>;
  studySets: Array<{
    id: string;
    title: string;
    description: string;
    subjectTag: string;
    courseId: string | null;
    folderId: string | null;
    isFavorite: boolean;
    updatedAt: string;
  }>;
  trash: {
    courses: Array<{ id: string; title: string }>;
    studySets: Array<{ id: string; title: string }>;
  };
  recentActivities: Array<{
    id: string;
    activityType: string;
    score: number;
    maxScore: number;
    xpEarned: number;
    createdAt: string;
  }>;
  searchResults: {
    studySets: Array<{ id: string; title: string; subjectTag: string }>;
    notes: Array<{ id: string; studySetId: string; title: string; depthMode: string }>;
    chunks: Array<{
      id: string;
      studySetId: string;
      documentId: string;
      pageNumber: number;
      snippet: string;
    }>;
  } | null;
}

export function DashboardClient({ userName }: { userName: string }) {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "favorites" | "trash">("all");
  const setDialogRef = useRef<HTMLDialogElement>(null);
  const courseDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const [newSetTitle, setNewSetTitle] = useState("");
  const [newSetDesc, setNewSetDesc] = useState("");
  const [newSetTag, setNewSetTag] = useState("General");
  const [newSetCourseId, setNewSetCourseId] = useState("");

  const [newCourseTitle, setNewCourseTitle] = useState("");
  const [newCourseCode, setNewCourseCode] = useState("");
  const [newCourseTerm, setNewCourseTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery<WorkspaceResponse>({
    queryKey: ["workspace", debouncedSearch],
    queryFn: () => {
      const url =
        debouncedSearch.length >= 2
          ? `/api/workspace?q=${encodeURIComponent(debouncedSearch)}`
          : "/api/workspace";
      return fetchJson<WorkspaceResponse>(url, undefined, "Failed to load workspace");
    },
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["workspace"] });

  const handleCreateSet = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg(null);
    try {
      const json = await fetchJson<{
        studySet?: WorkspaceResponse["studySets"][number];
      }>(
        "/api/study-sets",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: newSetTitle,
            description: newSetDesc,
            subjectTag: newSetTag,
            courseId: newSetCourseId || null,
          }),
        },
        "Failed to create study set"
      );
      await queryClient.cancelQueries({ queryKey: ["workspace"] });
      if (json.studySet) {
        queryClient.setQueryData<WorkspaceResponse>(["workspace", debouncedSearch], (prev) => {
          if (!prev) return prev;
          const exists = prev.studySets.some((s) => s.id === json.studySet!.id);
          return exists
            ? prev
            : { ...prev, studySets: [json.studySet!, ...prev.studySets] };
        });
      }
      setNewSetTitle("");
      setNewSetDesc("");
      setDialogRef.current?.close();
      await refresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Create failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg(null);
    try {
      const json = await fetchJson<{
        course?: WorkspaceResponse["courses"][number];
      }>(
        "/api/courses",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: newCourseTitle,
            code: newCourseCode,
            term: newCourseTerm,
          }),
        },
        "Failed to create course"
      );
      await queryClient.cancelQueries({ queryKey: ["workspace"] });
      if (json.course) {
        queryClient.setQueryData<WorkspaceResponse>(["workspace", debouncedSearch], (prev) => {
          if (!prev) return prev;
          const exists = prev.courses.some((c) => c.id === json.course!.id);
          return exists ? prev : { ...prev, courses: [json.course!, ...prev.courses] };
        });
      }
      setNewCourseTitle("");
      setNewCourseCode("");
      setNewCourseTerm("");
      courseDialogRef.current?.close();
      await refresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Create course failed");
    } finally {
      setBusy(false);
    }
  };

  const runWorkspaceMutation = async (url: string, init: RequestInit, fallbackErr: string) => {
    setErrMsg(null);
    try {
      const res = await fetch(url, init);
      await parseJsonResponse(res, fallbackErr);
      await refresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : fallbackErr);
    }
  };

  const toggleFavorite = async (id: string, current: boolean) => {
    await runWorkspaceMutation(
      `/api/study-sets/${id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isFavorite: !current }),
      },
      "Failed updating favorite"
    );
  };

  const moveSetToTrash = async (id: string) => {
    await runWorkspaceMutation(
      `/api/study-sets/${id}`,
      { method: "DELETE" },
      "Failed moving study set to trash"
    );
  };

  const restoreSet = async (id: string) => {
    await runWorkspaceMutation(
      `/api/study-sets/${id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restore: true }),
      },
      "Failed restoring study set"
    );
  };

  const permanentlyDeleteSet = async (id: string) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm("Permanently delete this study set and all indexed sources? This cannot be undone.")
    ) {
      return;
    }
    await runWorkspaceMutation(
      `/api/study-sets/${id}?permanent=true`,
      { method: "DELETE" },
      "Failed deleting study set"
    );
  };

  const visibleSets =
    filterMode === "favorites"
      ? (data?.studySets ?? []).filter((s) => s.isFavorite)
      : data?.studySets ?? [];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-ink)] sm:text-3xl">
            Welcome back, {userName.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {data?.profile?.studyGoal ?? "Organize courses, upload study sources, and track verified mastery."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => courseDialogRef.current?.showModal()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-elevated)]"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            New Course
          </button>
          <button
            type="button"
            onClick={() => setDialogRef.current?.showModal()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Study Set
          </button>
        </div>
      </div>

      {/* Real DB Metrics Strip */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs font-medium text-[var(--text-muted)]">Active Study Sets</p>
          <p className="mt-1 text-2xl font-bold">{data?.studySets.length ?? 0}</p>
        </div>
        <div className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs font-medium text-[var(--text-muted)]">Courses</p>
          <p className="mt-1 text-2xl font-bold">{data?.courses.length ?? 0}</p>
        </div>
        <div className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            <Trophy className="h-3.5 w-3.5 text-[var(--amber)]" aria-hidden="true" /> Total XP
          </p>
          <p className="mt-1 text-2xl font-bold">{data?.profile?.xp ?? 0}</p>
        </div>
        <div className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            <Flame className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" /> Study Streak
          </p>
          <p className="mt-1 text-2xl font-bold">{data?.profile?.streakDays ?? 0}d</p>
        </div>
      </div>

      {/* Global Search & Filter Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <label htmlFor="workspace-search" className="visually-hidden">
            Search study sets, notes, and source chunks
          </label>
          <input
            id="workspace-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search study sets, notes, or ingested pages..."
            className="min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-4 pl-10 text-sm text-[var(--text-ink)]"
          />
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          {(["all", "favorites", "trash"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilterMode(tab)}
              className={`min-h-8 rounded-lg px-3 text-xs font-semibold capitalize transition-colors ${
                filterMode === tab
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
              }`}
            >
              {tab === "trash"
                ? `Trash (${data?.trash.studySets.length ?? 0})`
                : tab === "favorites"
                ? "Favorites"
                : "All Study Sets"}
            </button>
          ))}
        </div>
      </div>

      {errMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] p-3 text-sm text-[var(--rose)]">
          {errMsg}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] p-3 text-sm text-[var(--rose)]">
          Failed to load workspace data.
        </div>
      )}

      {/* Search Results */}
      {data?.searchResults && (
        <section className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--bg-surface)] p-4">
          <h2 className="text-sm font-bold text-[var(--accent)]">
            Search matches for &ldquo;{searchQuery}&rdquo;
          </h2>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div>
              <p className="text-xs font-semibold text-[var(--text-muted)]">Study Sets</p>
              <ul className="mt-1 space-y-1 text-sm">
                {data.searchResults.studySets.map((s) => (
                  <li key={s.id}>
                    <Link href={`/study-sets/${s.id}`} className="text-[var(--accent)] hover:underline">
                      {s.title}
                    </Link>
                  </li>
                ))}
                {data.searchResults.studySets.length === 0 && (
                  <li className="text-xs text-[var(--text-muted)]">No matching sets</li>
                )}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold text-[var(--text-muted)]">Notes</p>
              <ul className="mt-1 space-y-1 text-sm">
                {data.searchResults.notes.map((n) => (
                  <li key={n.id}>
                    <Link
                      href={`/study-sets/${n.studySetId}?tab=notes`}
                      className="text-[var(--accent)] hover:underline"
                    >
                      {n.title}
                    </Link>
                  </li>
                ))}
                {data.searchResults.notes.length === 0 && (
                  <li className="text-xs text-[var(--text-muted)]">No matching notes</li>
                )}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold text-[var(--text-muted)]">Source Passages</p>
              <ul className="mt-1 space-y-1.5 text-xs">
                {data.searchResults.chunks.map((c) => (
                  <li key={c.id} className="rounded-lg bg-[var(--bg-elevated)] p-2">
                    <Link
                      href={`/study-sets/${c.studySetId}?doc=${c.documentId}&page=${c.pageNumber}`}
                      className="font-semibold text-[var(--accent)] hover:underline"
                    >
                      Page {c.pageNumber}
                    </Link>
                    <p className="mt-0.5 line-clamp-2 text-[var(--text-muted)]">{c.snippet}</p>
                  </li>
                ))}
                {data.searchResults.chunks.length === 0 && (
                  <li className="text-xs text-[var(--text-muted)]">No matching passages</li>
                )}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Courses Shelf */}
      {(data?.courses.length ?? 0) > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Courses
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data!.courses.map((course) => (
              <Link
                key={course.id}
                href={`/courses/${course.id}`}
                className="surface-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 hover:border-[var(--accent)]/50 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-code rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">
                    {course.code || "COURSE"}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">{course.term}</span>
                </div>
                <p className="mt-2 font-bold text-[var(--text-ink)]">{course.title}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Study Sets or Trash */}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            />
          ))}
        </div>
      ) : filterMode === "trash" ? (
        <section className="space-y-3">
          <h2 className="text-base font-bold">Trash &amp; Recovery</h2>
          {(data?.trash.studySets.length ?? 0) === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-sm text-[var(--text-muted)]">
              Trash is empty.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {data!.trash.studySets.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                >
                  <span className="font-semibold">{s.title}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => restoreSet(s.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--emerald-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--emerald)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => permanentlyDeleteSet(s.id)}
                      className="rounded-lg bg-[var(--rose-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rose)]"
                    >
                      Delete Forever
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : visibleSets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-bold">
            {filterMode === "favorites" ? "No favorite study sets yet" : "Create your first Study Set"}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--text-muted)]">
            A study set unifies your PDFs, lecture slides, recordings, AI notes, Nova tutor, and
            FSRS flashcard decks.
          </p>
          <button
            type="button"
            onClick={() => setDialogRef.current?.showModal()}
            className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> New Study Set
          </button>
        </div>
      ) : (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Study Sets
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleSets.map((set) => (
              <article
                key={set.id}
                className="surface-card flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-medium text-[var(--text-muted)]">
                      {set.subjectTag}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleFavorite(set.id, set.isFavorite)}
                        aria-label={set.isFavorite ? `Unfavorite ${set.title}` : `Favorite ${set.title}`}
                        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
                      >
                        <Star
                          className={`h-4 w-4 ${set.isFavorite ? "fill-[var(--amber)] text-[var(--amber)]" : ""}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSetToTrash(set.id)}
                        aria-label={`Move ${set.title} to trash`}
                        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <Link href={`/study-sets/${set.id}`} className="mt-3 block group">
                    <h3 className="text-base font-bold text-[var(--text-ink)] group-hover:text-[var(--accent)]">
                      {set.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-sm text-[var(--text-muted)]">
                      {set.description || "Open studio to ingest sources and generate study materials."}
                    </p>
                  </Link>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
                  <span className="text-xs text-[var(--text-muted)]">
                    Updated {new Date(set.updatedAt).toLocaleDateString()}
                  </span>
                  <Link
                    href={`/study-sets/${set.id}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> Open Studio
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Recent Activity */}
      {(data?.recentActivities.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2 className="text-sm font-bold text-[var(--text-ink)]">Recent Verified Activity</h2>
          <ul className="mt-3 divide-y divide-[var(--border-subtle)] text-sm">
            {data!.recentActivities.slice(0, 6).map((act) => (
              <li key={act.id} className="flex items-center justify-between py-2">
                <span className="capitalize text-[var(--text-ink)]">
                  {act.activityType.replace(/_/g, " ")} &middot; Score {act.score}/{act.maxScore}
                </span>
                <span className="font-mono-code text-xs font-semibold text-[var(--emerald)]">
                  +{act.xpEarned} XP
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Create Study Set Dialog */}
      <dialog
        ref={setDialogRef}
        aria-labelledby="new-set-title"
        className="m-auto w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-[var(--text-ink)] shadow-xl"
      >
        <h1 id="new-set-title" className="text-lg font-bold">
          Create New Study Set
        </h1>
        <form onSubmit={handleCreateSet} className="mt-4 space-y-4">
          <div>
            <label htmlFor="set-title-input" className="block text-sm font-medium">
              Title
            </label>
            <input
              id="set-title-input"
              type="text"
              required
              autoFocus
              value={newSetTitle}
              onChange={(e) => setNewSetTitle(e.target.value)}
              placeholder="e.g. Organic Chemistry II — Stereochemistry"
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="set-tag-input" className="block text-sm font-medium">
              Subject Tag
            </label>
            <input
              id="set-tag-input"
              type="text"
              value={newSetTag}
              onChange={(e) => setNewSetTag(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          {(data?.courses.length ?? 0) > 0 && (
            <div>
              <label htmlFor="set-course-select" className="block text-sm font-medium">
                Course (optional)
              </label>
              <select
                id="set-course-select"
                value={newSetCourseId}
                onChange={(e) => setNewSetCourseId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              >
                <option value="">No Course</option>
                {data!.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="set-desc-input" className="block text-sm font-medium">
              Description
            </label>
            <textarea
              id="set-desc-input"
              rows={2}
              value={newSetDesc}
              onChange={(e) => setNewSetDesc(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDialogRef.current?.close()}
              className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
            >
              {busy ? "Creating..." : "Create Study Set"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Create Course Dialog */}
      <dialog
        ref={courseDialogRef}
        aria-labelledby="new-course-title"
        className="m-auto w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-[var(--text-ink)] shadow-xl"
      >
        <h1 id="new-course-title" className="text-lg font-bold">
          Create Course
        </h1>
        <form onSubmit={handleCreateCourse} className="mt-4 space-y-4">
          <div>
            <label htmlFor="course-title-input" className="block text-sm font-medium">
              Course Name
            </label>
            <input
              id="course-title-input"
              type="text"
              required
              autoFocus
              value={newCourseTitle}
              onChange={(e) => setNewCourseTitle(e.target.value)}
              placeholder="e.g. Systems Neuroscience"
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="course-code-input" className="block text-sm font-medium">
                Code
              </label>
              <input
                id="course-code-input"
                type="text"
                value={newCourseCode}
                onChange={(e) => setNewCourseCode(e.target.value)}
                placeholder="NEUR 301"
                className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="course-term-input" className="block text-sm font-medium">
                Term
              </label>
              <input
                id="course-term-input"
                type="text"
                value={newCourseTerm}
                onChange={(e) => setNewCourseTerm(e.target.value)}
                placeholder="Fall 2026"
                className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => courseDialogRef.current?.close()}
              className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
            >
              Create Course
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
