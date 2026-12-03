"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LearnForgeLogo } from "@/components/ui/Logo";
import { parseJsonResponse } from "@/lib/http/safe-json";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      await parseJsonResponse<{ user?: unknown }>(res, "Unable to register");
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error during registration");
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
          Create your workspace
        </h1>
        <p className="mt-1 text-center text-sm text-[var(--text-muted)]">
          Persistent study sets, citation-locked RAG, and FSRS mastery.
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
            <label htmlFor="signup-name" className="block text-sm font-medium text-[var(--text-ink)]">
              Full name
            </label>
            <input
              id="signup-name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-ink)]"
              placeholder="Ada Lovelace"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-sm font-medium text-[var(--text-ink)]">
              Email address
            </label>
            <input
              id="signup-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-ink)]"
              placeholder="ada@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="signup-password"
              className="block text-sm font-medium text-[var(--text-ink)]"
            >
              Password
            </label>
            <p id="signup-pwd-hint" className="mt-0.5 text-xs text-[var(--text-muted)]">
              At least 8 characters.
            </p>
            <input
              id="signup-password"
              type="password"
              required
              minLength={8}
              aria-describedby="signup-pwd-hint"
              autoComplete="new-password"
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
            {submitting ? "Creating workspace..." : "Create Free Account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--text-muted)]">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-[var(--accent)] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
