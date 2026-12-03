"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDown,
  BarChart3,
  Download,
  Eye,
  GitMerge,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  WifiOff,
} from "lucide-react";
import type { OcclusionMask } from "@/db/schema";
import {
  getOfflineCards,
  queueOfflineReview,
  saveOfflineCards,
  syncOfflineReviewQueue,
} from "@/lib/offline/indexeddb";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface PreviewOutcome {
  rating: 1 | 2 | 3 | 4;
  label: "Again" | "Hard" | "Good" | "Easy";
  intervalDays: number;
  nextDue: string;
}

interface EnrichedCard {
  id: string;
  deckId: string;
  cardType: "basic" | "cloze" | "image_occlusion" | "concept_definition";
  front: string;
  back: string;
  clozeText: string | null;
  occlusionJson: { imageUrl: string; masks: OcclusionMask[] } | null;
  position: number;
  fsrs: {
    reps: number;
    lapses: number;
    scheduledDays: number;
    due: string;
    state: string;
  };
  preview: PreviewOutcome[];
}

interface FlashcardsApiResponse {
  decks: Array<{ id: string; title: string; description: string; studySetId: string | null }>;
  cards: EnrichedCard[];
  metrics: {
    total: number;
    studied: number;
    newCount: number;
    due: number;
    masteryPct: number;
    studyMinutesTotal: number;
  };
  analytics: {
    heatmap: Array<{ date: string; count: number }>;
    forecast: Array<{ date: string; dueCount: number }>;
    ratingCounts: Record<number, number>;
    difficultyTrend: Array<{ step: number; difficulty: number; stability: number }>;
  };
}

export function FlashcardsClient() {
  const qc = useQueryClient();
  const [selectedDeckId, setSelectedDeckId] = useState<string>("");
  const [flipped, setFlipped] = useState(false);
  const [revealedMaskIds, setRevealedMaskIds] = useState<string[]>([]);
  const [viewTab, setViewTab] = useState<"studio" | "analytics">("studio");

  // Create forms
  const [newDeckTitle, setNewDeckTitle] = useState("");
  const [newDeckSetId, setNewDeckSetId] = useState("");
  const [genCount, setGenCount] = useState(5);
  const [generating, setGenerating] = useState(false);

  const [cardType, setCardType] = useState<
    "basic" | "cloze" | "image_occlusion" | "concept_definition"
  >("basic");
  const [cardFront, setCardFront] = useState("");
  const [cardBack, setCardBack] = useState("");
  const [clozeText, setClozeText] = useState("");
  const [occImageUrl, setOccImageUrl] = useState("/icon.svg");
  const [occLabel, setOccLabel] = useState("Core Region");

  // Embedded Tutor
  const [tutorQ, setTutorQ] = useState("");
  const [tutorReply, setTutorReply] = useState<string | null>(null);
  const [tutorBusy, setTutorBusy] = useState(false);

  // Merge decks
  const [mergeSourceId, setMergeSourceId] = useState("");
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [offlineFallbackCards, setOfflineFallbackCards] = useState<EnrichedCard[]>([]);

  const { data: ws } = useQuery<{ studySets: Array<{ id: string; title: string }> }>({
    queryKey: ["workspace-for-cards"],
    queryFn: () => fetchJson("/api/workspace", undefined, "Failed workspace load"),
  });

  const { data, isLoading } = useQuery<FlashcardsApiResponse>({
    queryKey: ["flashcards-studio", selectedDeckId],
    queryFn: () => {
      const q = selectedDeckId ? `?deckId=${encodeURIComponent(selectedDeckId)}` : "";
      return fetchJson(`/api/flashcards${q}`, undefined, "Failed fetching flashcards");
    },
  });

  useEffect(() => {
    if (data?.cards) {
      saveOfflineCards(
        data.cards.map((c) => ({
          id: c.id,
          deckId: c.deckId,
          cardType: c.cardType,
          front: c.front,
          back: c.back,
          clozeText: c.clozeText,
        }))
      ).catch(() => {});
    } else {
      getOfflineCards().then((cached) => {
        if (cached.length > 0) {
          setOfflineFallbackCards(
            cached.map((c, idx) => ({
              id: c.id,
              deckId: c.deckId,
              cardType: "basic",
              front: c.front,
              back: c.back,
              clozeText: null,
              occlusionJson: null,
              position: idx,
              fsrs: { reps: 0, lapses: 0, scheduledDays: 0, due: new Date().toISOString(), state: "New" },
              preview: [
                { rating: 1, label: "Again", intervalDays: 0, nextDue: new Date().toISOString() },
                { rating: 2, label: "Hard", intervalDays: 1, nextDue: new Date().toISOString() },
                { rating: 3, label: "Good", intervalDays: 2, nextDue: new Date().toISOString() },
                { rating: 4, label: "Easy", intervalDays: 4, nextDue: new Date().toISOString() },
              ],
            }))
          );
        }
      });
    }
  }, [data?.cards]);

  useEffect(() => {
    const onOnline = async () => {
      const { synced } = await syncOfflineReviewQueue();
      if (synced > 0) {
        setStatusBanner(`Synced ${synced} offline FSRS review(s) cleanly!`);
        await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [qc]);

  const activeDeck = useMemo(
    () => data?.decks.find((d) => d.id === selectedDeckId) ?? data?.decks[0] ?? null,
    [data?.decks, selectedDeckId]
  );

  const cards = useMemo(() => {
    const list = data?.cards ?? offlineFallbackCards;
    if (!selectedDeckId) return list;
    return list.filter((c) => c.deckId === selectedDeckId);
  }, [data?.cards, offlineFallbackCards, selectedDeckId]);

  const activeCard = cards[0] ?? null;

  const submitRating = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!activeCard) return;
      setErrorBanner(null);
      try {
        if (!navigator.onLine) throw new Error("offline");
        const res = await fetch("/api/flashcards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "review_card",
            cardId: activeCard.id,
            rating,
            durationMs: 4200,
          }),
        });
        if (!res.ok) throw new Error("Review submit error");
        setFlipped(false);
        setRevealedMaskIds([]);
        await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
        setStatusBanner("FSRS-6 schedule updated.");
      } catch {
        await queueOfflineReview({
          clientEventId: crypto.randomUUID(),
          cardId: activeCard.id,
          rating,
          durationMs: 4200,
          queuedAt: new Date().toISOString(),
        });
        setFlipped(false);
        setStatusBanner("Offline: FSRS review queued safely in IndexedDB for sync.");
      }
    },
    [activeCard, qc]
  );

  // Keyboard shortcuts: Space to flip, 1/2/3/4 for FSRS rating
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!activeCard) return;
      if (e.code === "Space") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "1") {
        void submitRating(1);
      } else if (e.key === "2") {
        void submitRating(2);
      } else if (e.key === "3") {
        void submitRating(3);
      } else if (e.key === "4") {
        void submitRating(4);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeCard, submitRating]);

  const handleCreateDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckTitle.trim()) return;
    setErrorBanner(null);
    try {
      const res = await fetch("/api/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_deck",
          title: newDeckTitle.trim(),
          studySetId: newDeckSetId || null,
        }),
      });
      const json = await parseJsonResponse<{ deck?: { id: string } }>(res, "Failed creating deck");
      if (json.deck) {
        setNewDeckTitle("");
        setSelectedDeckId(json.deck.id);
        await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed creating deck");
    }
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const deckId = activeDeck?.id;
    if (!deckId) {
      setErrorBanner("Create or select a deck first.");
      return;
    }
    setErrorBanner(null);
    try {
      const res = await fetch("/api/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_card",
          deckId,
          cardType,
          front: cardFront.trim(),
          back: cardBack.trim(),
          clozeText: cardType === "cloze" ? clozeText.trim() || cardFront.trim() : null,
          occlusionJson:
            cardType === "image_occlusion"
              ? {
                  imageUrl: occImageUrl.trim() || "/icon.svg",
                  masks: [{ id: "m1", x: 18, y: 20, w: 64, h: 32, label: occLabel || "Hidden Term" }],
                }
              : null,
        }),
      });
      await parseJsonResponse(res, "Failed adding flashcard");
      setCardFront("");
      setCardBack("");
      setClozeText("");
      await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
      setStatusBanner("Added flashcard to deck.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed adding flashcard");
    }
  };

  const handleGenerateAiCards = async () => {
    const deckId = activeDeck?.id;
    const studySetId = activeDeck?.studySetId || newDeckSetId || ws?.studySets[0]?.id;
    if (!deckId || !studySetId) {
      setErrorBanner("Link a deck to a Study Set to auto-generate source cards.");
      return;
    }
    setGenerating(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_cards",
          deckId,
          studySetId,
          count: genCount,
          includeCloze: true,
        }),
      });
      await parseJsonResponse(res, "Failed generating flashcards");
      await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
      setStatusBanner("Generated source-grounded flashcards.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed generating flashcards");
    } finally {
      setGenerating(false);
    }
  };

  const handleAskCardTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tutorQ.trim() || !activeCard) return;
    setTutorBusy(true);
    setErrorBanner(null);
    try {
      const csRes = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_session",
          studySetId: activeDeck?.studySetId ?? null,
          title: "Flashcard Tutor",
          mode: "direct",
        }),
      });
      const csJson = await parseJsonResponse<{ session: { id: string } }>(
        csRes,
        "Failed opening card tutor"
      );
      const msgRes = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_message",
          sessionId: csJson.session.id,
          content: `Regarding flashcard Front: "${activeCard.front}" | Back: "${activeCard.back}" -> ${tutorQ.trim()}`,
          mode: "direct",
        }),
      });
      const msgJson = await parseJsonResponse<{ assistantMessage?: { content?: string } }>(
        msgRes,
        "Failed querying card tutor"
      );
      setTutorReply(msgJson.assistantMessage?.content ?? "Reviewed.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Card tutor request failed");
    } finally {
      setTutorBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-ink)]">Flashcards & FSRS-6 Studio</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Spaced-repetition study engine with Cloze, Image Occlusion, offline sync, Anki `.apkg`
            exports, and embedded Nova tutor.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewTab("studio")}
            className={`min-h-10 rounded-xl px-3.5 text-xs font-semibold ${
              viewTab === "studio"
                ? "bg-[var(--accent)] text-white"
                : "border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            }`}
          >
            3-Pane Review Studio
          </button>
          <button
            type="button"
            onClick={() => setViewTab("analytics")}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold ${
              viewTab === "analytics"
                ? "bg-[var(--accent)] text-white"
                : "border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            }`}
          >
            <BarChart3 className="h-4 w-4" /> FSRS Analytics & Heatmap
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await syncOfflineReviewQueue();
              setStatusBanner(`Offline queue check: ${res.synced} synced, ${res.remaining} pending.`);
              await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
            }}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Offline
          </button>
        </div>
      </header>

      {/* Metrics Strip */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        {[
          { label: "Total", value: data?.metrics.total ?? cards.length },
          { label: "Studied", value: data?.metrics.studied ?? 0 },
          { label: "New", value: data?.metrics.newCount ?? 0 },
          { label: "Due Now", value: data?.metrics.due ?? 0 },
          { label: "Mastery", value: `${data?.metrics.masteryPct ?? 0}%` },
          { label: "Minutes", value: data?.metrics.studyMinutesTotal ?? 0 },
        ].map((m) => (
          <div
            key={m.label}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {m.label}
            </p>
            <p className="mt-1 text-lg font-bold text-[var(--text-ink)]">{m.value}</p>
          </div>
        ))}
      </section>

      {statusBanner && (
        <div role="status" className="rounded-xl bg-[var(--emerald-soft)] px-4 py-2 text-xs text-[var(--emerald)]">
          {statusBanner}
        </div>
      )}
      {errorBanner && (
        <div role="alert" className="rounded-xl bg-[var(--rose-soft)] px-4 py-2 text-xs text-[var(--rose)]">
          {errorBanner}
        </div>
      )}

      {viewTab === "analytics" ? (
        <section className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-base font-bold text-[var(--text-ink)]">14-Day Workload Forecast</h2>
            <div className="grid grid-cols-7 gap-2">
              {(data?.analytics.forecast ?? []).map((f) => (
                <div
                  key={f.date}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-center"
                >
                  <div className="text-[10px] text-[var(--text-muted)]">{f.date.slice(5)}</div>
                  <div className="mt-1 text-sm font-bold text-[var(--accent)]">{f.dueCount}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-base font-bold text-[var(--text-ink)]">Rating Distribution</h2>
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                { r: 1, name: "Again" },
                { r: 2, name: "Hard" },
                { r: 3, name: "Good" },
                { r: 4, name: "Easy" },
              ].map((item) => (
                <div
                  key={item.r}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                >
                  <div className="text-xs font-semibold text-[var(--text-muted)]">{item.name}</div>
                  <div className="mt-1 text-xl font-bold text-[var(--text-ink)]">
                    {data?.analytics.ratingCounts[item.r] ?? 0}
                  </div>
                </div>
              ))}
            </div>
            <h3 className="pt-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Activity Heatmap ({data?.analytics.heatmap.length ?? 0} active day(s))
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {(data?.analytics.heatmap ?? []).slice(0, 30).map((d) => (
                <span
                  key={d.date}
                  className="rounded-md bg-[var(--emerald-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--emerald)]"
                >
                  {d.date}: {d.count}
                </span>
              ))}
              {(data?.analytics.heatmap ?? []).length === 0 && (
                <span className="text-xs text-[var(--text-muted)]">
                  Complete flashcard reviews to populate your heatmap.
                </span>
              )}
            </div>
          </div>
        </section>
      ) : (
        /* 3-PANE STUDIO */
        <div className="grid gap-5 lg:grid-cols-12">
          {/* LEFT PANE: Decks & Card Builder */}
          <aside className="lg:col-span-3 space-y-4">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Layers className="h-3.5 w-3.5" /> Decks
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedDeckId("")}
                  className="text-xs font-semibold text-[var(--accent)]"
                >
                  All
                </button>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {(data?.decks ?? []).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedDeckId(d.id);
                      setFlipped(false);
                    }}
                    className={`w-full rounded-xl px-3 py-2 text-left text-xs font-semibold ${
                      activeDeck?.id === d.id
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "hover:bg-[var(--bg-elevated)]"
                    }`}
                  >
                    {d.title}
                  </button>
                ))}
              </div>

              {activeDeck && (
                <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    <a
                      href={`/api/flashcards/export?deckId=${activeDeck.id}&format=apkg`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold"
                    >
                      <Download className="h-3 w-3" /> .apkg
                    </a>
                    <a
                      href={`/api/flashcards/export?deckId=${activeDeck.id}&format=tsv`}
                      className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold"
                    >
                      Anki TSV
                    </a>
                    <a
                      href={`/api/flashcards/export?deckId=${activeDeck.id}&format=csv`}
                      className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold"
                    >
                      CSV
                    </a>
                  </div>

                  {(data?.decks.length ?? 0) > 1 && (
                    <div className="flex gap-1">
                      <select
                        aria-label="Merge another deck into active deck"
                        value={mergeSourceId}
                        onChange={(e) => setMergeSourceId(e.target.value)}
                        className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px]"
                      >
                        <option value="">Merge deck into this...</option>
                        {(data?.decks ?? [])
                          .filter((x) => x.id !== activeDeck.id)
                          .map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.title}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!mergeSourceId}
                        onClick={async () => {
                          if (!mergeSourceId) return;
                          await fetch("/api/flashcards", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              action: "merge_decks",
                              sourceDeckId: mergeSourceId,
                              targetDeckId: activeDeck.id,
                            }),
                          });
                          setMergeSourceId("");
                          await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
                        }}
                        className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold"
                        title="Merge Deck"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={genCount}
                      onChange={(e) => setGenCount(Number(e.target.value))}
                      className="w-14 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={generating}
                      onClick={handleGenerateAiCards}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      {generating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      AI Generate
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateDeck} className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <input
                  type="text"
                  required
                  placeholder="New deck title..."
                  value={newDeckTitle}
                  onChange={(e) => setNewDeckTitle(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
                />
                <select
                  aria-label="Study Set for new deck"
                  value={newDeckSetId}
                  onChange={(e) => setNewDeckSetId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                >
                  <option value="">Link Study Set (optional)</option>
                  {(ws?.studySets ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--accent-soft)] py-1.5 text-xs font-semibold text-[var(--accent)]"
                >
                  <Plus className="h-3.5 w-3.5" /> Create Deck
                </button>
              </form>
            </div>

            {/* Add Card Form */}
            <form
              onSubmit={handleCreateCard}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2.5"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Add Flashcard
              </h3>
              <select
                aria-label="Card Type"
                value={cardType}
                onChange={(e) =>
                  setCardType(
                    e.target.value as "basic" | "cloze" | "image_occlusion" | "concept_definition"
                  )
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
              >
                <option value="basic">Basic Q&A</option>
                <option value="cloze">Cloze Deletion</option>
                <option value="image_occlusion">Image Occlusion</option>
                <option value="concept_definition">Concept Definition</option>
              </select>
              <input
                type="text"
                required
                placeholder="Front / Question..."
                value={cardFront}
                onChange={(e) => setCardFront(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Back / Answer..."
                value={cardBack}
                onChange={(e) => setCardBack(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
              />
              {cardType === "cloze" && (
                <input
                  type="text"
                  placeholder="Cloze sentence e.g. ATP is made by {{c1::ATP synthase}}"
                  value={clozeText}
                  onChange={(e) => setClozeText(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
                />
              )}
              {cardType === "image_occlusion" && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    placeholder="Image URL"
                    value={occImageUrl}
                    onChange={(e) => setOccImageUrl(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Occlusion Mask Label"
                    value={occLabel}
                    onChange={(e) => setOccLabel(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
                  />
                </div>
              )}
              <button
                type="submit"
                className="w-full rounded-xl bg-[var(--accent)] py-2 text-xs font-semibold text-white"
              >
                Save Card
              </button>
            </form>
          </aside>

          {/* CENTER PANE: Active Study Card & FSRS Controls */}
          <main className="lg:col-span-6 space-y-4">
            {isLoading && !offlineFallbackCards.length ? (
              <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-sm text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading flashcards...
              </div>
            ) : activeCard ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-5">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-semibold uppercase text-[var(--accent)]">
                    {activeCard.cardType.replace("_", " ")} · {activeCard.fsrs.state}
                  </span>
                  <span>
                    Reps: {activeCard.fsrs.reps} · Queue: {cards.length} card(s)
                  </span>
                </div>

                {/* Card Surface */}
                <div
                  onClick={() => setFlipped((f) => !f)}
                  className="min-h-[240px] cursor-pointer rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-6 flex flex-col justify-center space-y-4"
                >
                  <p className="text-base font-semibold text-[var(--text-ink)]">
                    {activeCard.cardType === "cloze" && activeCard.clozeText && !flipped
                      ? activeCard.clozeText.replace(/\{\{c\d+::([^}]+)\}\}/g, "[ ... ]")
                      : activeCard.front}
                  </p>

                  {activeCard.occlusionJson && (
                    <div className="relative mx-auto max-w-xs overflow-hidden rounded-xl border border-[var(--border-subtle)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeCard.occlusionJson.imageUrl}
                        alt={activeCard.front}
                        className="h-36 w-full object-contain bg-[var(--bg-surface)] p-2"
                      />
                      <svg
                        viewBox="0 0 100 100"
                        className="absolute inset-0 h-full w-full"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {activeCard.occlusionJson.masks.map((m) => {
                          const revealed = flipped || revealedMaskIds.includes(m.id);
                          return (
                            <g
                              key={m.id}
                              onClick={() =>
                                setRevealedMaskIds((prev) =>
                                  prev.includes(m.id) ? prev : [...prev, m.id]
                                )
                              }
                              className="cursor-pointer"
                            >
                              <rect
                                x={m.x}
                                y={m.y}
                                width={m.w}
                                height={m.h}
                                rx={3}
                                fill={revealed ? "rgba(16,185,129,0.22)" : "#4338ca"}
                                stroke="#ffffff"
                                strokeWidth={1.5}
                              />
                              <text
                                x={m.x + m.w / 2}
                                y={m.y + m.h / 2 + 2}
                                textAnchor="middle"
                                fontSize="6"
                                fill="#ffffff"
                                fontWeight="700"
                              >
                                {revealed ? m.label : "?"}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  )}

                  {flipped ? (
                    <div className="border-t border-[var(--border-subtle)] pt-4 text-sm leading-relaxed text-[var(--emerald)]">
                      <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider">
                        Answer
                      </span>
                      {activeCard.back}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">
                      Click card or press <kbd className="rounded border px-1">Space</kbd> to
                      reveal answer.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setFlipped((f) => !f)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-semibold"
                  >
                    <Eye className="h-4 w-4" />
                    {flipped ? "Hide Answer" : "Reveal Answer (Space)"}
                  </button>

                  {cards.length > 1 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const rotated = [...cards.slice(1).map((c) => c.id), activeCard.id];
                        await fetch("/api/flashcards", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "reorder_cards",
                            deckId: activeCard.deckId,
                            orderedCardIds: rotated,
                          }),
                        });
                        await qc.invalidateQueries({ queryKey: ["flashcards-studio"] });
                      }}
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 text-xs font-semibold"
                    >
                      <ArrowUpDown className="h-3.5 w-3.5" /> Skip to Back
                    </button>
                  )}
                </div>

                {/* FSRS Rating Buttons */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {activeCard.preview.map((p) => (
                    <button
                      key={p.rating}
                      type="button"
                      onClick={() => submitRating(p.rating)}
                      className="min-h-12 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-center hover:border-[var(--accent)]"
                    >
                      <div className="text-xs font-bold text-[var(--text-ink)]">
                        {p.rating}. {p.label}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {p.intervalDays <= 0 ? "< 1d" : `${p.intervalDays}d`}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-muted)]">
                No flashcards in this selection yet. Create a deck and add or AI-generate cards on
                the left.
                {offlineFallbackCards.length > 0 && (
                  <p className="mt-2 inline-flex items-center gap-1 text-xs">
                    <WifiOff className="h-3.5 w-3.5" /> Cached cards available.
                  </p>
                )}
              </div>
            )}
          </main>

          {/* RIGHT PANE: Embedded Nova Card Tutor */}
          <aside className="lg:col-span-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3 h-fit">
            <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <MessageSquare className="h-3.5 w-3.5 text-[var(--accent)]" /> Card Helper (Nova)
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Stuck on the current card? Ask for a mnemonic, contrast, or intuitive breakdown.
            </p>
            <form onSubmit={handleAskCardTutor} className="space-y-2">
              <textarea
                rows={3}
                value={tutorQ}
                onChange={(e) => setTutorQ(e.target.value)}
                placeholder="Give me a memory hook for this card..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
              />
              <button
                type="submit"
                disabled={tutorBusy || !activeCard}
                className="inline-flex w-full min-h-9 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] text-xs font-semibold text-white disabled:opacity-50"
              >
                {tutorBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Ask Nova
              </button>
            </form>
            {tutorReply && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs leading-relaxed text-[var(--text-ink)]">
                {tutorReply}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
