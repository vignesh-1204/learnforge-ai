"use client";

import React, { useState } from "react";
import Link from "next/link";
import { LearnForgeLogo } from "@/components/ui/Logo";
import { parseJsonResponse } from "@/lib/http/safe-json";

export default function ResetPasswordPage() {
  const [step, setStep] = useState<"request" | "confirm">("request");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", email }),
      });
      const data = await parseJsonResponse<{
        message?: string;
        previewResetToken?: string;
      }>(res, "Request failed");
      if (data.previewResetToken) {
        setToken(data.previewResetToken);
      }
      setStatusMsg(data.message ?? "Reset token issued.");
      setStep("confirm");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", token, newPassword }),
      });
      const data = await parseJsonResponse<{ message?: string }>(res, "Reset failed");
      setStatusMsg(data.message ?? "Password updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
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
        <h1 className="text-center text-xl font-bold text-[var(--text-ink)]">Password Recovery</h1>

        {error && (
          <div role="alert" className="mt-4 rounded-xl bg-[var(--rose-soft)] p-3 text-sm text-[var(--rose)]">
            {error}
          </div>
        )}
        {statusMsg && (
          <div role="status" className="mt-4 rounded-xl bg-[var(--emerald-soft)] p-3 text-sm text-[var(--emerald)]">
            {statusMsg}
          </div>
        )}

        {step === "request" ? (
          <form onSubmit={handleRequest} className="mt-5 space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-sm font-medium">
                Account email
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-11 w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white"
            >
              Request Reset Token
            </button>
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="mt-5 space-y-4">
            <div>
              <label htmlFor="reset-token" className="block text-sm font-medium">
                Reset token
              </label>
              <input
                id="reset-token"
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 font-mono-code text-xs"
              />
            </div>
            <div>
              <label htmlFor="reset-new-pwd" className="block text-sm font-medium">
                New password (min 8 chars)
              </label>
              <input
                id="reset-new-pwd"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-11 w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white"
            >
              Confirm Password Reset
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-[var(--text-muted)]">
          <Link href="/login" className="font-semibold text-[var(--accent)] hover:underline">
            Return to login
          </Link>
        </p>
      </div>
    </div>
  );
}
