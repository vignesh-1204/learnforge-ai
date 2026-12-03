"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  GitBranch,
  Loader2,
  MessageSquare,
  Mic,
  Pin,
  Plus,
  RotateCcw,
  Send,
  Volume2,
} from "lucide-react";
import type { CitationRef } from "@/db/schema";
import { SafeMarkdown } from "@/components/ui/SafeMarkdown";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface WorkspaceLite {
  studySets: Array<{ id: string; title: string; subjectTag: string }>;
}

interface TutorResponse {
  sessions: Array<{
    id: string;
    title: string;
    mode: string;
    studySetId: string | null;
  }>;
  messages: Array<{
    id: string;
    role: string;
    content: string;
    citationsJson: CitationRef[];
    isPinned: boolean;
    branchId: string;
    isDemo: boolean;
  }>;
  activeSessionId: string | null;
}

export function TutorPageClient() {
  const qc = useQueryClient();
  const [selectedSetId, setSelectedSetId] = useState<string>("");
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [branchId, setBranchId] = useState<string>("main");
  const [mode, setMode] = useState<"socratic" | "direct" | "exam_coach" | "guided" | "casual">(
    "socratic"
  );
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedCitation, setSelectedCitation] = useState<CitationRef | null>(null);

  const { data: ws } = useQuery<WorkspaceLite>({
    queryKey: ["workspace-lite"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const { data: tutorData, isLoading, refetch } = useQuery<TutorResponse>({
    queryKey: ["standalone-tutor", selectedSetId, selectedSessionId, branchId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (selectedSetId) params.set("studySetId", selectedSetId);
      if (selectedSessionId) params.set("sessionId", selectedSessionId);
      if (branchId) params.set("branchId", branchId);
      return fetchJson(`/api/tutor?${params.toString()}`, undefined, "Failed loading Nova sessions");
    },
  });

  const handleCreateSession = async () => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_session",
          studySetId: selectedSetId || null,
          title: `Nova Tutor (${mode})`,
          mode,
        }),
      });
      const json = await parseJsonResponse<{ session?: { id: string } }>(
        res,
        "Could not create session"
      );
      if (json.session) {
        setSelectedSessionId(json.session.id);
        setBranchId("main");
        await refetch();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not create session");
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setSending(true);
    setErrorMsg(null);
    try {
      let sid = selectedSessionId || tutorData?.activeSessionId || "";
      if (!sid) {
        const cr = await fetch("/api/tutor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_session",
            studySetId: selectedSetId || null,
            title: "Nova Tutor Conversation",
            mode,
          }),
        });
        const cj = await parseJsonResponse<{ session: { id: string } }>(
          cr,
          "Session creation failed"
        );
        sid = cj.session.id;
        setSelectedSessionId(sid);
      }
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_message",
          sessionId: sid,
          content: prompt.trim(),
          mode,
          branchId,
        }),
      });
      await parseJsonResponse(res, "Failed sending message");
      setPrompt("");
      await qc.invalidateQueries({ queryKey: ["standalone-tutor"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error contacting Nova");
    } finally {
      setSending(false);
    }
  };

  const handleSpeak = async (text: string) => {
    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text: text.slice(0, 1200) }),
      });
      const json = await parseJsonResponse<{
        mode?: string;
        mimeType?: string;
        base64?: string;
      }>(res, "TTS unavailable");
      if (json.mode === "audio" && json.base64) {
        void new Audio(`data:${json.mimeType};base64,${json.base64}`).play();
      } else if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 800)));
      }
    } catch {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 800)));
      }
    }
  };

  const handleVoiceInput = () => {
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
      setErrorMsg("Speech recognition unavailable in this browser.");
      return;
    }
    const rec = new Rec();
    rec.lang = "en-US";
    rec.onresult = (evt) => {
      const t = evt.results[0]?.[0]?.transcript ?? "";
      if (t) setPrompt((p) => (p ? `${p} ${t}` : t));
    };
    rec.start();
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)]">Nova AI Tutor</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Multi-mode study tutor with citation locking, branching, pinned explanations, and voice
            I/O.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Scope Study Set"
            value={selectedSetId}
            onChange={(e) => {
              setSelectedSetId(e.target.value);
              setSelectedSessionId("");
            }}
            className="min-h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
          >
            <option value="">All Study Sets (Workspace Grounded)</option>
            {(ws?.studySets ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Tutoring Mode"
            value={mode}
            onChange={(e) =>
              setMode(
                e.target.value as "socratic" | "direct" | "exam_coach" | "guided" | "casual"
              )
            }
            className="min-h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
          >
            <option value="socratic">Socratic Mode</option>
            <option value="direct">Direct Explanation</option>
            <option value="exam_coach">Exam Coach</option>
            <option value="guided">Guided Scaffolding</option>
            <option value="casual">Casual Study Buddy</option>
          </select>

          <button
            type="button"
            onClick={handleCreateSession}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-4 w-4" /> New Session
          </button>
        </div>
      </header>

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2.5 text-xs text-[var(--rose)]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Session Sidebar */}
        <aside className="lg:col-span-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3 h-fit">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Sessions ({tutorData?.sessions.length ?? 0})
          </h2>
          <div className="space-y-1.5">
            {(tutorData?.sessions ?? []).map((s) => {
              const active = (selectedSessionId || tutorData?.activeSessionId) === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSelectedSessionId(s.id);
                    setBranchId("main");
                  }}
                  className={`w-full rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "text-[var(--text-ink)] hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <div className="truncate">{s.title}</div>
                  <div className="text-[11px] font-normal text-[var(--text-muted)] capitalize">
                    {s.mode.replace("_", " ")}
                  </div>
                </button>
              );
            })}
            {(tutorData?.sessions ?? []).length === 0 && !isLoading && (
              <p className="text-xs text-[var(--text-muted)]">
                Send a message below to start your first Nova session.
              </p>
            )}
          </div>
        </aside>

        {/* Main Chat Panel */}
        <section className="lg:col-span-9 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <MessageSquare className="h-4 w-4 text-[var(--accent)]" />
              <span>
                Active Branch: <code>{branchId}</code>
              </span>
              {branchId !== "main" && (
                <button
                  type="button"
                  onClick={() => setBranchId("main")}
                  className="text-[var(--accent)] underline"
                >
                  Return to main
                </button>
              )}
            </div>
            {tutorData?.activeSessionId && (
              <button
                type="button"
                onClick={async () => {
                  await fetch("/api/tutor", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "reset_session",
                      sessionId: tutorData.activeSessionId,
                    }),
                  });
                  await refetch();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--text-muted)]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Chat
              </button>
            )}
          </div>

          <div className="min-h-[340px] max-h-[500px] space-y-3 overflow-y-auto pr-1">
            {(tutorData?.messages ?? []).map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border p-4 ${
                  m.role === "user"
                    ? "ml-8 border-[var(--accent)]/30 bg-[var(--accent-soft)]/40"
                    : "mr-4 border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span className="font-bold uppercase tracking-wider">
                    {m.role === "user" ? "You" : "Nova Tutor"}
                    {m.isDemo ? " · Demo Mode" : ""}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch("/api/tutor", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "toggle_pin", messageId: m.id }),
                        });
                        await refetch();
                      }}
                      className={`rounded p-1 ${m.isPinned ? "text-[var(--amber)]" : ""}`}
                      title="Pin response"
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setBranchId(`branch-${m.id.slice(0, 6)}`)}
                      className="rounded p-1"
                      title="Fork branch from this turn"
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSpeak(m.content)}
                      className="rounded p-1"
                      title="Read aloud"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <SafeMarkdown
                  markdown={m.content}
                  citations={m.citationsJson}
                  onCitationClick={(cit) => setSelectedCitation(cit)}
                />
              </div>
            ))}
          </div>

          {selectedCitation && (
            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3 text-xs">
              <div className="flex items-center justify-between font-bold text-[var(--accent)]">
                <span>
                  Verified Citation: {selectedCitation.documentTitle} · Page{" "}
                  {selectedCitation.pageNumber}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCitation(null)}
                  className="underline"
                >
                  Close
                </button>
              </div>
              <p className="mt-1 text-[var(--text-ink)]">{selectedCitation.excerpt}</p>
            </div>
          )}

          <form onSubmit={handleSend} className="flex gap-2">
            <button
              type="button"
              onClick={handleVoiceInput}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)]"
              aria-label="Speak question"
            >
              <Mic className="h-4 w-4" />
            </button>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask Nova to explain, quiz you, or dissect an equation..."
              className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={sending || !prompt.trim()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send
            </button>
          </form>

          {selectedSetId && (
            <p className="text-xs text-[var(--text-muted)]">
              Want side-by-side full document viewing? Open{" "}
              <Link href={`/study-sets/${selectedSetId}`} className="text-[var(--accent)] underline">
                this Study Set Studio
              </Link>
              .
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
