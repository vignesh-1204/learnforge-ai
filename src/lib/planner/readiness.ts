import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  achievements,
  examAttempts,
  fsrsStates,
  knowledgeConcepts,
  learningActivities,
  profiles,
  studyPlans,
} from "@/db/schema";

export interface ExamReadinessBreakdown {
  readinessScore: number;
  formula: string;
  factors: {
    avgFsrsRetrievabilityPct: number;
    recentQuizAccuracyPct: number;
    syllabusCompletionPct: number;
    topicMasteryPct: number;
  };
  evidenceCounts: {
    cardsTracked: number;
    quizAttempts: number;
    syllabusCompleted: number;
    syllabusTotal: number;
    conceptsTracked: number;
  };
  disclaimer: string;
}

export function computeReadinessScore(factors: {
  avgFsrsRetrievabilityPct: number;
  recentQuizAccuracyPct: number;
  syllabusCompletionPct: number;
  topicMasteryPct: number;
}): number {
  const weighted =
    0.4 * factors.avgFsrsRetrievabilityPct +
    0.3 * factors.recentQuizAccuracyPct +
    0.15 * factors.syllabusCompletionPct +
    0.15 * factors.topicMasteryPct;
  return Math.round(Math.max(0, Math.min(100, weighted)) * 10) / 10;
}

export async function calculateUserExamReadiness(
  userId: string
): Promise<ExamReadinessBreakdown> {
  const db = await getDb();

  const [cards, attempts, plans, concepts] = await Promise.all([
    db.select().from(fsrsStates).where(eq(fsrsStates.userId, userId)),
    db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.userId, userId))
      .orderBy(desc(examAttempts.completedAt))
      .limit(20),
    db.select().from(studyPlans).where(eq(studyPlans.userId, userId)),
    db.select().from(knowledgeConcepts).where(eq(knowledgeConcepts.userId, userId)),
  ]);

  const nowMs = Date.now();
  let retrievabilitySum = 0;
  let reviewedCards = 0;
  for (const c of cards) {
    if (c.reps > 0) {
      reviewedCards++;
      const daysElapsed = c.lastReview
        ? Math.max(0, (nowMs - c.lastReview.getTime()) / (1000 * 60 * 60 * 24))
        : 0;
      const stability = Math.max(0.2, c.stability || 1);
      // FSRS power-law forgetting curve approximation: R(t, S) = (1 + 19/81 * t / S)^-0.5
      const r = Math.pow(1 + (19 / 81) * (daysElapsed / stability), -0.5);
      retrievabilitySum += Math.min(1, Math.max(0, r)) * 100;
    }
  }
  const avgFsrsRetrievabilityPct =
    reviewedCards > 0 ? Math.round((retrievabilitySum / reviewedCards) * 10) / 10 : 0;

  const recentQuizAccuracyPct =
    attempts.length > 0
      ? Math.round(
          (attempts.reduce((s, a) => s + a.scorePct, 0) / attempts.length) * 10
        ) / 10
      : 0;

  let syllabusTotal = 0;
  let syllabusCompleted = 0;
  for (const p of plans) {
    for (const item of p.syllabusJson ?? []) {
      syllabusTotal++;
      if (item.completed) syllabusCompleted++;
    }
  }
  const syllabusCompletionPct =
    syllabusTotal > 0 ? Math.round((syllabusCompleted / syllabusTotal) * 1000) / 10 : 0;

  const topicMasteryPct =
    concepts.length > 0
      ? Math.round(
          (concepts.reduce((s, c) => s + c.masteryPct, 0) / concepts.length) * 10
        ) / 10
      : 0;

  const factors = {
    avgFsrsRetrievabilityPct,
    recentQuizAccuracyPct,
    syllabusCompletionPct,
    topicMasteryPct,
  };

  return {
    readinessScore: computeReadinessScore(factors),
    formula:
      "0.40 * FSRS Retrievability + 0.30 * Quiz Accuracy + 0.15 * Syllabus Completion + 0.15 * Concept Mastery",
    factors,
    evidenceCounts: {
      cardsTracked: cards.length,
      quizAttempts: attempts.length,
      syllabusCompleted,
      syllabusTotal,
      conceptsTracked: concepts.length,
    },
    disclaimer:
      "Computed strictly from your persisted review, quiz, syllabus, and concept mastery records. Not a statistically calibrated standardized-exam score prediction.",
  };
}

const BADGE_RULES = [
  {
    key: "first_study_activity",
    title: "First Spark",
    description: "Completed your first tracked learning activity.",
    check: (xp: number) => xp >= 10,
  },
  {
    key: "scholar_100xp",
    title: "Centurion Scholar",
    description: "Earned 100 XP across active learning studios.",
    check: (xp: number) => xp >= 100,
  },
  {
    key: "streak_3",
    title: "Momentum Builder",
    description: "Maintained a 3-day study streak.",
    check: (_xp: number, streak: number) => streak >= 3,
  },
];

export async function recordLearningActivity(params: {
  userId: string;
  studySetId?: string | null;
  activityType: string;
  score: number;
  maxScore: number;
  xpEarned: number;
  durationSec: number;
  metadata?: Record<string, unknown>;
}): Promise<{ xpTotal: number; streakDays: number }> {
  const db = await getDb();
  await db.insert(learningActivities).values({
    id: crypto.randomUUID(),
    userId: params.userId,
    studySetId: params.studySetId ?? null,
    activityType: params.activityType,
    score: params.score,
    maxScore: params.maxScore,
    xpEarned: params.xpEarned,
    durationSec: params.durationSec,
    metadataJson: params.metadata ?? {},
  });

  const profileRows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, params.userId))
    .limit(1);

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  let nextXp = params.xpEarned;
  let nextStreak = 1;
  if (profileRows[0]) {
    const p = profileRows[0];
    nextXp = p.xp + params.xpEarned;
    if (p.lastActiveDate === today) {
      nextStreak = Math.max(1, p.streakDays);
    } else if (p.lastActiveDate === yesterday) {
      nextStreak = p.streakDays + 1;
    } else {
      nextStreak = 1;
    }

    await db
      .update(profiles)
      .set({
        xp: nextXp,
        streakDays: nextStreak,
        lastActiveDate: today,
        updatedAt: new Date(),
      })
      .where(and(eq(profiles.userId, params.userId)));
  }

  for (const rule of BADGE_RULES) {
    if (rule.check(nextXp, nextStreak)) {
      await db
        .insert(achievements)
        .values({
          id: crypto.randomUUID(),
          userId: params.userId,
          badgeKey: rule.key,
          title: rule.title,
          description: rule.description,
        })
        .onConflictDoNothing();
    }
  }

  return { xpTotal: nextXp, streakDays: nextStreak };
}
