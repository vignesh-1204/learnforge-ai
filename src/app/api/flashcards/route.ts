import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  flashcardDecks,
  flashcards,
  fsrsStates,
  knowledgeConcepts,
  reviewEvents,
  studySets,
  type CitationRef,
} from "@/db/schema";
import { generateStructuredJson } from "@/lib/ai/router";
import { requireApiUser } from "@/lib/auth/session";
import {
  applyFsrsReview,
  computeCardRetrievability,
  createInitialFsrsState,
  previewFsrsOutcomes,
  type FsrsRatingValue,
} from "@/lib/fsrs/scheduler";
import { recordLearningActivity } from "@/lib/planner/readiness";
import { buildGroundedContextBlock } from "@/lib/rag/bm25";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const flashcardActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_deck"),
    title: z.string().min(1).max(140),
    description: z.string().max(400).optional(),
    studySetId: z.string().nullable().optional(),
  }),
  z.object({
    action: z.literal("create_card"),
    deckId: z.string().min(1),
    cardType: z.enum(["basic", "cloze", "image_occlusion", "concept_definition"]).default("basic"),
    front: z.string().min(1).max(1000),
    back: z.string().min(1).max(2000),
    clozeText: z.string().max(1500).optional().nullable(),
    occlusionJson: z
      .object({
        imageUrl: z.string().min(1),
        figureId: z.string().optional(),
        masks: z.array(
          z.object({
            id: z.string(),
            x: z.number(),
            y: z.number(),
            w: z.number(),
            h: z.number(),
            label: z.string(),
          })
        ),
      })
      .nullable()
      .optional(),
  }),
  z.object({
    action: z.literal("generate_cards"),
    deckId: z.string().min(1),
    studySetId: z.string().min(1),
    count: z.number().int().min(1).max(15).default(5),
    includeCloze: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("review_card"),
    cardId: z.string().min(1),
    rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    durationMs: z.number().int().min(0).max(600_000).default(4000),
    clientEventId: z.string().max(120).optional(),
  }),
  z.object({
    action: z.literal("merge_decks"),
    sourceDeckId: z.string().min(1),
    targetDeckId: z.string().min(1),
  }),
  z.object({
    action: z.literal("reorder_cards"),
    deckId: z.string().min(1),
    orderedCardIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    action: z.literal("reorder_decks"),
    orderedDeckIds: z.array(z.string().min(1)).min(1),
  }),
]);

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const deckId = request.nextUrl.searchParams.get("deckId");
  const db = await getDb();

  const [decks, cards, states, events] = await Promise.all([
    db
      .select()
      .from(flashcardDecks)
      .where(and(eq(flashcardDecks.userId, auth.user.id), isNull(flashcardDecks.deletedAt)))
      .orderBy(asc(flashcardDecks.sortOrder), desc(flashcardDecks.updatedAt)),
    deckId
      ? db
          .select()
          .from(flashcards)
          .where(
            and(
              eq(flashcards.userId, auth.user.id),
              eq(flashcards.deckId, deckId),
              isNull(flashcards.deletedAt)
            )
          )
          .orderBy(asc(flashcards.position))
      : db
          .select()
          .from(flashcards)
          .where(and(eq(flashcards.userId, auth.user.id), isNull(flashcards.deletedAt)))
          .orderBy(asc(flashcards.position)),
    db.select().from(fsrsStates).where(eq(fsrsStates.userId, auth.user.id)),
    db
      .select()
      .from(reviewEvents)
      .where(eq(reviewEvents.userId, auth.user.id))
      .orderBy(desc(reviewEvents.reviewedAt))
      .limit(500),
  ]);

  const now = new Date();
  const stateByCard = new Map(states.map((s) => [s.cardId, s]));

  let studied = 0;
  let newCount = 0;
  let dueCount = 0;
  let masterySum = 0;

  const enrichedCards = await Promise.all(
    cards.map(async (card) => {
      const st = stateByCard.get(card.id) ?? {
        ...createInitialFsrsState(card.id, now),
        id: card.id,
        userId: auth.user.id,
        updatedAt: now,
      };
      if (st.reps === 0) {
        newCount++;
      } else {
        studied++;
        masterySum += computeCardRetrievability(st, now) * 100;
      }
      if (st.due.getTime() <= now.getTime()) {
        dueCount++;
      }
      const preview = await previewFsrsOutcomes(
        {
          cardId: card.id,
          due: st.due,
          stability: st.stability,
          difficulty: st.difficulty,
          elapsedDays: st.elapsedDays,
          scheduledDays: st.scheduledDays,
          reps: st.reps,
          lapses: st.lapses,
          learningSteps: st.learningSteps,
          state: st.state,
          lastReview: st.lastReview,
        },
        now
      );
      return { ...card, fsrs: st, preview };
    })
  );

  // Analytics: Heatmap (last 365 days), 14-day forecast, rating histogram
  const heatmapCounts = new Map<string, number>();
  const ratingCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let totalDurationMs = 0;

  for (const ev of events) {
    const dayKey = ev.reviewedAt.toISOString().slice(0, 10);
    heatmapCounts.set(dayKey, (heatmapCounts.get(dayKey) ?? 0) + 1);
    ratingCounts[ev.rating] = (ratingCounts[ev.rating] ?? 0) + 1;
    totalDurationMs += ev.durationMs;
  }

  const forecast: Array<{ date: string; dueCount: number }> = [];
  for (let d = 0; d < 14; d++) {
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);
    const label = dayStart.toISOString().slice(0, 10);
    const count = states.filter((s) => {
      const t = s.due.getTime();
      return d === 0 ? t < dayEnd.getTime() : t >= dayStart.getTime() && t < dayEnd.getTime();
    }).length;
    forecast.push({ date: label, dueCount: count });
  }

  const difficultyTrend = events
    .slice(0, 24)
    .reverse()
    .map((e, idx) => ({
      step: idx + 1,
      difficulty: Number(e.difficultyAfter.toFixed(2)),
      stability: Number(e.stabilityAfter.toFixed(2)),
    }));

  return NextResponse.json({
    decks,
    cards: enrichedCards,
    metrics: {
      total: cards.length,
      studied,
      newCount,
      due: dueCount,
      masteryPct: studied > 0 ? Math.round((masterySum / studied) * 10) / 10 : 0,
      studyMinutesTotal: Math.round(totalDurationMs / 60_000),
    },
    analytics: {
      heatmap: Array.from(heatmapCounts.entries()).map(([date, count]) => ({ date, count })),
      forecast,
      ratingCounts,
      difficultyTrend,
      recentEvents: events.slice(0, 20),
    },
  });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = flashcardActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid flashcard operation" }, { status: 400 });
  }

  const db = await getDb();
  const data = parsed.data;

  if (data.action === "create_deck") {
    if (data.studySetId) {
      const own = await db
        .select({ id: studySets.id })
        .from(studySets)
        .where(and(eq(studySets.id, data.studySetId), eq(studySets.userId, auth.user.id)))
        .limit(1);
      if (own.length === 0) return NextResponse.json({ error: "Study set not found" }, { status: 404 });
    }
    const id = crypto.randomUUID();
    await db.insert(flashcardDecks).values({
      id,
      userId: auth.user.id,
      studySetId: data.studySetId ?? null,
      title: data.title.trim(),
      description: data.description?.trim() ?? "",
    });
    const [created] = await db.select().from(flashcardDecks).where(eq(flashcardDecks.id, id));
    return NextResponse.json({ deck: created }, { status: 201 });
  }

  if (data.action === "create_card") {
    const deck = await db
      .select()
      .from(flashcardDecks)
      .where(and(eq(flashcardDecks.id, data.deckId), eq(flashcardDecks.userId, auth.user.id)))
      .limit(1);
    if (deck.length === 0) return NextResponse.json({ error: "Deck not found" }, { status: 404 });

    const cardId = crypto.randomUUID();
    const existingCount = await db
      .select({ id: flashcards.id })
      .from(flashcards)
      .where(eq(flashcards.deckId, data.deckId));

    await db.insert(flashcards).values({
      id: cardId,
      deckId: data.deckId,
      userId: auth.user.id,
      cardType: data.cardType,
      front: data.front.trim(),
      back: data.back.trim(),
      clozeText: data.clozeText?.trim() ?? null,
      occlusionJson: data.occlusionJson ?? null,
      position: existingCount.length,
    });

    const init = createInitialFsrsState(cardId);
    await db.insert(fsrsStates).values({
      id: crypto.randomUUID(),
      cardId,
      userId: auth.user.id,
      due: init.due,
      stability: init.stability,
      difficulty: init.difficulty,
      elapsedDays: init.elapsedDays,
      scheduledDays: init.scheduledDays,
      reps: init.reps,
      lapses: init.lapses,
      learningSteps: init.learningSteps,
      state: init.state,
      lastReview: init.lastReview,
    });

    const [created] = await db.select().from(flashcards).where(eq(flashcards.id, cardId));
    return NextResponse.json({ card: created }, { status: 201 });
  }

  if (data.action === "generate_cards") {
    const deckRows = await db
      .select()
      .from(flashcardDecks)
      .where(and(eq(flashcardDecks.id, data.deckId), eq(flashcardDecks.userId, auth.user.id)))
      .limit(1);
    if (deckRows.length === 0) return NextResponse.json({ error: "Deck not found" }, { status: 404 });

    const ranked = await retrieveGroundedChunks({
      userId: auth.user.id,
      studySetId: data.studySetId,
      query: "key definitions mechanisms formulas concepts",
      topK: Math.max(6, data.count),
    });
    const contextXml = buildGroundedContextBlock(ranked);

    const cardGenSchema = z.object({
      cards: z.array(
        z.object({
          cardType: z.enum(["basic", "cloze", "concept_definition"]).default("basic"),
          front: z.string(),
          back: z.string(),
          clozeText: z.string().nullable().optional(),
          citationId: z.string().optional(),
        })
      ),
    });

    const fallbackCards = () => {
      if (ranked.length === 0) {
        return {
          cards: [
            {
              cardType: "basic" as const,
              front: "How does spaced repetition optimize long-term recall?",
              back: "By scheduling each card right before predicted forgetting based on FSRS stability and difficulty.",
              clozeText: null,
            },
          ],
        };
      }
      return {
        cards: ranked.slice(0, data.count).map((r, idx) => {
          const sentences = r.chunk.content.split(/(?<=[.!?])\s+/).filter(Boolean);
          const coreSentence = sentences[0] ?? r.chunk.content.slice(0, 160);
          if (data.includeCloze && idx % 2 === 1) {
            const words = coreSentence.split(/\s+/);
            const targetWord = words.find((w) => w.length > 5)?.replace(/[^a-zA-Z0-9-]/g, "") || "concept";
            return {
              cardType: "cloze" as const,
              front: coreSentence.replace(targetWord, "[...]"),
              back: targetWord,
              clozeText: coreSentence.replace(targetWord, `{{c1::${targetWord}}}`),
              citationId: r.citation.citationId,
            };
          }
          return {
            cardType: "concept_definition" as const,
            front: `Explain the concept from ${r.citation.documentTitle} (Page ${r.citation.pageNumber}): ${r.chunk.headingPath || "Core Idea"}`,
            back: coreSentence.slice(0, 260),
            clozeText: null,
            citationId: r.citation.citationId,
          };
        }),
      };
    };

    const generated = await generateStructuredJson<z.infer<typeof cardGenSchema>>(
      auth.user.id,
      {
        tier: "fast",
        system: `Generate ${data.count} high-yield flashcards grounded strictly in <retrieved_sources>. Return JSON: { "cards": [{ "cardType": "basic"|"cloze"|"concept_definition", "front", "back", "clozeText", "citationId" }] }. For cloze cards, include {{c1::term}} in clozeText.`,
        messages: [{ role: "user", content: contextXml }],
      },
      (raw) => cardGenSchema.parse(raw),
      fallbackCards
    );

    const citById = new Map(ranked.map((r) => [r.citation.citationId, r.citation]));
    const existingCount = await db
      .select({ id: flashcards.id })
      .from(flashcards)
      .where(eq(flashcards.deckId, data.deckId));

    const cardRows = generated.data.cards.map((c, i) => {
      const cardId = crypto.randomUUID();
      const verifiedCit: CitationRef | null = c.citationId
        ? citById.get(c.citationId) ?? null
        : ranked[0]?.citation ?? null;
      return {
        id: cardId,
        deckId: data.deckId,
        userId: auth.user.id,
        cardType: c.cardType,
        front: c.front.trim(),
        back: c.back.trim(),
        clozeText: c.clozeText ?? null,
        sourceCitationJson: verifiedCit,
        position: existingCount.length + i,
      };
    });
    if (cardRows.length > 0) {
      await db.insert(flashcards).values(cardRows);
      const fsrsRows = cardRows.map((cardRow) => {
        const init = createInitialFsrsState(cardRow.id);
        return {
          id: crypto.randomUUID(),
          cardId: cardRow.id,
          userId: auth.user.id,
          due: init.due,
          stability: init.stability,
          difficulty: init.difficulty,
          elapsedDays: init.elapsedDays,
          scheduledDays: init.scheduledDays,
          reps: init.reps,
          lapses: init.lapses,
          learningSteps: init.learningSteps,
          state: init.state,
          lastReview: init.lastReview,
        };
      });
      await db.insert(fsrsStates).values(fsrsRows);
    }

    return NextResponse.json({ ok: true, count: cardRows.length, isDemo: generated.isDemo }, { status: 201 });
  }

  if (data.action === "review_card") {
    if (data.clientEventId) {
      const dup = await db
        .select({ id: reviewEvents.id })
        .from(reviewEvents)
        .where(eq(reviewEvents.clientEventId, data.clientEventId))
        .limit(1);
      if (dup.length > 0) {
        return NextResponse.json({ ok: true, deduplicated: true });
      }
    }

    const cardRows = await db
      .select()
      .from(flashcards)
      .where(and(eq(flashcards.id, data.cardId), eq(flashcards.userId, auth.user.id)))
      .limit(1);
    if (cardRows.length === 0) return NextResponse.json({ error: "Card not found" }, { status: 404 });
    const card = cardRows[0];

    const stateRows = await db
      .select()
      .from(fsrsStates)
      .where(and(eq(fsrsStates.cardId, card.id), eq(fsrsStates.userId, auth.user.id)))
      .limit(1);

    const now = new Date();
    const currentSnapshot = stateRows[0]
      ? {
          cardId: card.id,
          due: stateRows[0].due,
          stability: stateRows[0].stability,
          difficulty: stateRows[0].difficulty,
          elapsedDays: stateRows[0].elapsedDays,
          scheduledDays: stateRows[0].scheduledDays,
          reps: stateRows[0].reps,
          lapses: stateRows[0].lapses,
          learningSteps: stateRows[0].learningSteps,
          state: stateRows[0].state,
          lastReview: stateRows[0].lastReview,
        }
      : createInitialFsrsState(card.id, now);

    const reviewed = await applyFsrsReview(currentSnapshot, data.rating as FsrsRatingValue, now);

    if (stateRows[0]) {
      await db
        .update(fsrsStates)
        .set({
          due: reviewed.next.due,
          stability: reviewed.next.stability,
          difficulty: reviewed.next.difficulty,
          elapsedDays: reviewed.next.elapsedDays,
          scheduledDays: reviewed.next.scheduledDays,
          reps: reviewed.next.reps,
          lapses: reviewed.next.lapses,
          learningSteps: reviewed.next.learningSteps,
          state: reviewed.next.state,
          lastReview: reviewed.next.lastReview,
          updatedAt: now,
        })
        .where(eq(fsrsStates.id, stateRows[0].id));
    } else {
      await db.insert(fsrsStates).values({
        id: crypto.randomUUID(),
        cardId: card.id,
        userId: auth.user.id,
        due: reviewed.next.due,
        stability: reviewed.next.stability,
        difficulty: reviewed.next.difficulty,
        elapsedDays: reviewed.next.elapsedDays,
        scheduledDays: reviewed.next.scheduledDays,
        reps: reviewed.next.reps,
        lapses: reviewed.next.lapses,
        learningSteps: reviewed.next.learningSteps,
        state: reviewed.next.state,
        lastReview: reviewed.next.lastReview,
      });
    }

    await db.insert(reviewEvents).values({
      id: crypto.randomUUID(),
      cardId: card.id,
      deckId: card.deckId,
      userId: auth.user.id,
      rating: data.rating,
      durationMs: data.durationMs,
      scheduledDays: reviewed.scheduledDays,
      stabilityAfter: reviewed.stabilityAfter,
      difficultyAfter: reviewed.difficultyAfter,
      clientEventId: data.clientEventId ?? null,
    });

    const deckRow = await db
      .select({ studySetId: flashcardDecks.studySetId })
      .from(flashcardDecks)
      .where(eq(flashcardDecks.id, card.deckId))
      .limit(1);

    const studySetId = deckRow[0]?.studySetId ?? null;
    if (studySetId && data.rating >= 3) {
      await db
        .update(knowledgeConcepts)
        .set({
          masteryPct: Math.min(100, Math.round(computeCardRetrievability(reviewed.next, now) * 100)),
          isWeak: false,
          updatedAt: now,
        })
        .where(and(eq(knowledgeConcepts.studySetId, studySetId), eq(knowledgeConcepts.userId, auth.user.id)));
    }

    await recordLearningActivity({
      userId: auth.user.id,
      studySetId,
      activityType: "flashcard",
      score: data.rating * 25,
      maxScore: 100,
      xpEarned: data.rating >= 3 ? 10 : 5,
      durationSec: Math.max(1, Math.round(data.durationMs / 1000)),
    });

    return NextResponse.json({ ok: true, fsrs: reviewed.next });
  }

  if (data.action === "merge_decks") {
    if (data.sourceDeckId === data.targetDeckId) {
      return NextResponse.json({ error: "Select two distinct decks to merge" }, { status: 400 });
    }
    const owned = await db
      .select()
      .from(flashcardDecks)
      .where(
        and(
          inArray(flashcardDecks.id, [data.sourceDeckId, data.targetDeckId]),
          eq(flashcardDecks.userId, auth.user.id),
          isNull(flashcardDecks.deletedAt)
        )
      );
    if (owned.length < 2) {
      return NextResponse.json({ error: "Both decks must belong to your account" }, { status: 404 });
    }

    await db
      .update(flashcards)
      .set({ deckId: data.targetDeckId, updatedAt: new Date() })
      .where(and(eq(flashcards.deckId, data.sourceDeckId), eq(flashcards.userId, auth.user.id)));

    await db
      .update(flashcardDecks)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(flashcardDecks.id, data.sourceDeckId), eq(flashcardDecks.userId, auth.user.id)));

    return NextResponse.json({ ok: true });
  }

  if (data.action === "reorder_cards") {
    for (let i = 0; i < data.orderedCardIds.length; i++) {
      await db
        .update(flashcards)
        .set({ position: i, updatedAt: new Date() })
        .where(
          and(
            eq(flashcards.id, data.orderedCardIds[i]),
            eq(flashcards.deckId, data.deckId),
            eq(flashcards.userId, auth.user.id)
          )
        );
    }
    return NextResponse.json({ ok: true });
  }

  // reorder_decks
  for (let i = 0; i < data.orderedDeckIds.length; i++) {
    await db
      .update(flashcardDecks)
      .set({ sortOrder: i, updatedAt: new Date() })
      .where(and(eq(flashcardDecks.id, data.orderedDeckIds[i]), eq(flashcardDecks.userId, auth.user.id)));
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const cardId = request.nextUrl.searchParams.get("cardId");
  const deckId = request.nextUrl.searchParams.get("deckId");
  const db = await getDb();

  if (cardId) {
    await db
      .update(flashcards)
      .set({ deletedAt: new Date() })
      .where(and(eq(flashcards.id, cardId), eq(flashcards.userId, auth.user.id)));
    return NextResponse.json({ ok: true });
  }
  if (deckId) {
    await db
      .update(flashcardDecks)
      .set({ deletedAt: new Date() })
      .where(and(eq(flashcardDecks.id, deckId), eq(flashcardDecks.userId, auth.user.id)));
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "cardId or deckId required" }, { status: 400 });
}
