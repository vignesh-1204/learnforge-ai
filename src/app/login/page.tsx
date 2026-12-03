"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LearnForgeLogo } from "@/components/ui/Logo";
import { parseJsonResponse } from "@/lib/http/safe-json";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      await parseJsonResponse<{ user?: unknown }>(res, "Unable to sign in");
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error while signing in");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex justify-center">
          <Link href="/">
            <LearnForgeLogo />
          </Link>
        </div>
        <h1 className="text-center text-2xl font-bold text-[var(--text-ink)]">
          Sign in to LearnForge AI
        </h1>
        <p className="mt-1 text-center text-sm text-[var(--text-muted)]">
          Access your study sets, FSRS review queue, and AI studios.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-[var(--rose)]/30 bg-[var(--rose-soft)] px-3.5 py-2.5 text-sm text-[var(--rose)]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-[var(--text-ink)]">
              Email address
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-ink)]"
              placeholder="scholar@university.edu"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-[var(--text-ink)]"
              >
                Password
              </label>
              <Link
                href="/reset-password"
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-ink)]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-11 w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--text-muted)]">
          New to LearnForge AI?{" "}
          <Link href="/signup" className="font-semibold text-[var(--accent)] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
