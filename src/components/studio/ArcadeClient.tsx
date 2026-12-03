"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Flame, Gamepad2, Heart, Play, Trophy } from "lucide-react";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface ArcadeCard {
  id: string;
  front: string;
  back: string;
  studySetId?: string | null;
}

interface ArcadeResponse {
  cards: ArcadeCard[];
  history: Array<{
    id: string;
    activityType: string;
    score: number;
    maxScore: number;
    xpEarned: number;
    createdAt: string;
  }>;
  personalBests: Record<string, number>;
  xp: number;
  streakDays: number;
}

const STARTER_POOL: ArcadeCard[] = [
  { id: "st-1", front: "ATP Synthase", back: "Chemiosmosis proton gradient phosphorylates ADP into ATP" },
  { id: "st-2", front: "FSRS Algorithm", back: "Free Spaced Repetition Scheduler computing memory stability" },
  { id: "st-3", front: "Reciprocal Rank Fusion", back: "Combines dense vector ranking with sparse BM25 scores" },
  { id: "st-4", front: "Bayes Theorem", back: "Posterior probability proportional to likelihood times prior" },
  { id: "st-5", front: "AES-256-GCM", back: "Authenticated symmetric encryption protecting confidentiality and integrity" },
];

type Mode = "arcade_match" | "arcade_tf" | "arcade_survival" | "arcade_fill";

export function ArcadeClient() {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>("arcade_match");
  const [playing, setPlaying] = useState(false);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [roundIdx, setRoundIdx] = useState(0);
  const [correctHits, setCorrectHits] = useState(0);
  const [totalTries, setTotalTries] = useState(0);
  const [selectedTermId, setSelectedTermId] = useState<string | null>(null);
  const [matchedIds, setMatchedIds] = useState<string[]>([]);
  const [fillGuess, setFillGuess] = useState("");
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [playing]);

  const { data } = useQuery<ArcadeResponse>({
    queryKey: ["arcade-data"],
    queryFn: () => fetchJson("/api/arcade", undefined, "Failed loading arcade"),
  });

  const pool = useMemo(() => {
    const userCards = data?.cards ?? [];
    return userCards.length >= 4 ? userCards.slice(0, 8) : STARTER_POOL;
  }, [data?.cards]);

  const usingStarter = (data?.cards.length ?? 0) < 4;

  const startRound = (targetMode: Mode) => {
    setMode(targetMode);
    setPlaying(true);
    setScore(0);
    setLives(3);
    setRoundIdx(0);
    setCorrectHits(0);
    setTotalTries(0);
    setMatchedIds([]);
    setSelectedTermId(null);
    setFillGuess("");
    setResultBanner(null);
    setElapsedSec(0);
  };

  const finishAndSave = async (finalScore: number, maxScore: number, hits: number, tries: number) => {
    setPlaying(false);
    const durationSec = Math.max(2, elapsedSec);
    const accuracyPct = tries > 0 ? Math.round((hits / tries) * 100) : 100;
    try {
      const res = await fetch("/api/arcade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameMode: mode,
          score: finalScore,
          maxScore,
          durationSec,
          accuracyPct,
        }),
      });
      const json = await parseJsonResponse<{ profile?: { xp?: number } }>(
        res,
        "Failed saving arcade score"
      );
      setResultBanner(
        `Run complete! Score ${finalScore}/${maxScore} (${accuracyPct}% accuracy) · +${
          json.profile?.xp !== undefined ? "XP recorded" : "Saved"
        }`
      );
      await qc.invalidateQueries({ queryKey: ["arcade-data"] });
    } catch (err) {
      setResultBanner(
        `Round finished (${finalScore}/${maxScore}), but save failed: ${
          err instanceof Error ? err.message : "Network error"
        }`
      );
    }
  };

  const shuffledBacks = useMemo(() => [...pool].reverse(), [pool]);
  const currentCard = pool[roundIdx % pool.length];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)]">Learning Arcade</h1>
          <p className="text-sm text-[var(--text-muted)]">
            {usingStarter
              ? "Playing with Starter Practice Pool (add >=4 flashcards in your decks to drill your own cards automatically)."
              : `Drilling your personal flashcard bank (${data?.cards.length} cards loaded).`}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent)]">
            <Trophy className="h-4 w-4" /> {data?.xp ?? 0} XP
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--amber-soft)] px-3 py-1.5 text-xs font-bold text-[var(--amber)]">
            <Flame className="h-4 w-4" /> {data?.streakDays ?? 0}d Streak
          </span>
        </div>
      </header>

      {/* 4 Game Launchers */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            { id: "arcade_match", title: "Term Matching", desc: "Pair concept fronts & backs cleanly." },
            { id: "arcade_tf", title: "True / False Sprint", desc: "Verify rapid-fire statement pairs." },
            { id: "arcade_survival", title: "Survival Quiz (3 Lives)", desc: "3 mistakes ends your streak run." },
            { id: "arcade_fill", title: "Fill-in-the-Blank Speed", desc: "Recall key terms from definitions." },
          ] as const
        ).map((g) => (
          <div
            key={g.id}
            className={`rounded-2xl border p-4 space-y-2 ${
              mode === g.id && playing
                ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-ink)]">{g.title}</h2>
              <Gamepad2 className="h-4 w-4 text-[var(--accent)]" />
            </div>
            <p className="text-xs text-[var(--text-muted)]">{g.desc}</p>
            <div className="flex items-center justify-between pt-1 text-xs">
              <span className="font-semibold text-[var(--emerald)]">
                Best: {data?.personalBests[g.id] ?? 0}
              </span>
              <button
                type="button"
                onClick={() => startRound(g.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 font-semibold text-white"
              >
                <Play className="h-3.5 w-3.5" /> Play
              </button>
            </div>
          </div>
        ))}
      </div>

      {resultBanner && (
        <div role="status" className="rounded-2xl bg-[var(--emerald-soft)] p-4 text-sm font-semibold text-[var(--emerald)]">
          {resultBanner}
        </div>
      )}

      {/* Playable Game Stage */}
      {playing && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3 text-xs font-bold">
            <span>
              Score: <span className="text-[var(--accent)]">{score}</span>
            </span>
            {mode === "arcade_survival" && (
              <span className="inline-flex items-center gap-1 text-[var(--rose)]">
                {Array.from({ length: Math.max(0, lives) }).map((_, i) => (
                  <Heart key={i} className="h-4 w-4 fill-current" />
                ))}
              </span>
            )}
            <button
              type="button"
              onClick={() => finishAndSave(score, Math.max(100, pool.length * 100), correctHits, totalTries)}
              className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1"
            >
              Finish & Save Score
            </button>
          </div>

          {mode === "arcade_match" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase text-[var(--text-muted)]">Terms</h3>
                {pool.map((c) => {
                  const done = matchedIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={done}
                      onClick={() => setSelectedTermId(c.id)}
                      className={`w-full rounded-xl border p-3 text-left text-xs font-semibold ${
                        done
                          ? "border-[var(--emerald)]/30 bg-[var(--emerald-soft)] opacity-60"
                          : selectedTermId === c.id
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                      }`}
                    >
                      {c.front}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase text-[var(--text-muted)]">Definitions</h3>
                {shuffledBacks.map((c) => {
                  const done = matchedIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={done || !selectedTermId}
                      onClick={() => {
                        if (!selectedTermId) return;
                        const nextTries = totalTries + 1;
                        setTotalTries(nextTries);
                        if (selectedTermId === c.id) {
                          const nextMatched = [...matchedIds, c.id];
                          const nextScore = score + 100;
                          const nextHits = correctHits + 1;
                          setMatchedIds(nextMatched);
                          setScore(nextScore);
                          setCorrectHits(nextHits);
                          setSelectedTermId(null);
                          if (nextMatched.length >= pool.length) {
                            void finishAndSave(nextScore, pool.length * 100, nextHits, nextTries);
                          }
                        } else {
                          setSelectedTermId(null);
                        }
                      }}
                      className={`w-full rounded-xl border p-3 text-left text-xs ${
                        done
                          ? "border-[var(--emerald)]/30 bg-[var(--emerald-soft)] opacity-60"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]"
                      }`}
                    >
                      {c.back}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(mode === "arcade_tf" || mode === "arcade_survival") &&
            currentCard &&
            (() => {
              const showMatchingPair = roundIdx % 2 === 0;
              const displayedBack = showMatchingPair
                ? currentCard.back
                : pool[(roundIdx + 1) % pool.length].back;
              const handleChoice = (claimedTrue: boolean) => {
                const ok = claimedTrue === showMatchingPair;
                const nextTries = totalTries + 1;
                const nextHits = correctHits + (ok ? 1 : 0);
                const nextScore = ok ? score + 100 : score;
                const nextLives = ok ? lives : lives - 1;
                setTotalTries(nextTries);
                setCorrectHits(nextHits);
                setScore(nextScore);
                setLives(nextLives);
                if ((mode === "arcade_survival" && nextLives <= 0) || roundIdx + 1 >= pool.length) {
                  void finishAndSave(nextScore, pool.length * 100, nextHits, nextTries);
                } else {
                  setRoundIdx((r) => r + 1);
                }
              };
              return (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5">
                    <div className="text-xs font-bold uppercase text-[var(--accent)]">
                      Prompt {roundIdx + 1} / {pool.length}
                    </div>
                    <p className="mt-2 text-base font-bold text-[var(--text-ink)]">
                      {currentCard.front}
                    </p>
                    <p className="mt-2 text-sm text-[var(--text-muted)]">
                      Paired Definition: {displayedBack}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => handleChoice(true)}
                      className="flex-1 min-h-11 rounded-xl bg-[var(--emerald)] font-semibold text-white text-sm"
                    >
                      True Match
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChoice(false)}
                      className="flex-1 min-h-11 rounded-xl bg-[var(--rose)] font-semibold text-white text-sm"
                    >
                      False Pair
                    </button>
                  </div>
                </div>
              );
            })()}

          {mode === "arcade_fill" && currentCard && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const expectedWords = currentCard.front
                  .toLowerCase()
                  .split(/\s+/)
                  .filter((w) => w.length > 2);
                const ok = expectedWords.some((w) => fillGuess.toLowerCase().includes(w));
                const nextTries = totalTries + 1;
                const nextHits = correctHits + (ok ? 1 : 0);
                const nextScore = ok ? score + 120 : score;
                setTotalTries(nextTries);
                setCorrectHits(nextHits);
                setScore(nextScore);
                setFillGuess("");
                if (roundIdx + 1 >= pool.length) {
                  void finishAndSave(nextScore, pool.length * 120, nextHits, nextTries);
                } else {
                  setRoundIdx((r) => r + 1);
                }
              }}
              className="space-y-4"
            >
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5">
                <p className="text-xs font-bold uppercase text-[var(--accent)]">
                  Definition {roundIdx + 1}/{pool.length}
                </p>
                <p className="mt-2 text-base font-semibold text-[var(--text-ink)]">
                  {currentCard.back}
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={fillGuess}
                  onChange={(e) => setFillGuess(e.target.value)}
                  placeholder="Type matching concept name..."
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[var(--accent)] px-5 text-xs font-semibold text-white"
                >
                  Check Answer
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
