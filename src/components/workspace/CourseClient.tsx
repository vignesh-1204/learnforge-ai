"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, BookOpen } from "lucide-react";

export function CourseClient({ courseId }: { courseId: string }) {
  const { data, isLoading } = useQuery<{
    courses: Array<{ id: string; title: string; code: string; term: string }>;
    studySets: Array<{
      id: string;
      title: string;
      description: string;
      subjectTag: string;
      courseId: string | null;
    }>;
  }>({
    queryKey: ["workspace"],
    queryFn: async () => {
      const res = await fetch("/api/workspace");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const course = data?.courses.find((c) => c.id === courseId);
  const sets = (data?.studySets ?? []).filter((s) => s.courseId === courseId);

  return (
    <div className="space-y-6">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Dashboard
      </Link>

      {isLoading ? (
        <div className="h-24 animate-pulse rounded-2xl bg-[var(--bg-surface)]" />
      ) : !course ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <h1 className="text-lg font-bold">Course not found</h1>
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <span className="font-mono-code rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">
              {course.code || "COURSE"} &middot; {course.term || "Active"}
            </span>
            <h1 className="mt-2 text-2xl font-bold">{course.title}</h1>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sets.map((s) => (
              <Link
                key={s.id}
                href={`/study-sets/${s.id}`}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 hover:border-[var(--accent)]"
              >
                <span className="text-xs font-medium text-[var(--text-muted)]">{s.subjectTag}</span>
                <h2 className="mt-1 font-bold text-[var(--text-ink)]">{s.title}</h2>
                <p className="mt-1 text-sm text-[var(--text-muted)]">{s.description}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)]">
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> Open Study Set
                </span>
              </Link>
            ))}
            {sets.length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">
                No study sets assigned to this course yet. Create one from Dashboard.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
