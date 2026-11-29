import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { flashcards, knowledgeConcepts, learningActivities, profiles } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { recordLearningActivity } from "@/lib/planner/readiness";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const submitArcadeSchema = z.object({
  gameMode: z.enum(["arcade_match", "arcade_tf", "arcade_survival", "arcade_fill"]),
  studySetId: z.string().nullable().optional(),
  score: z.number().int().min(0).max(100_000),
  maxScore: z.number().int().min(1).max(100_000),
  durationSec: z.number().int().min(1).max(3600),
  accuracyPct: z.number().min(0).max(100),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const [cardPool, history, profRows] = await Promise.all([
    db
      .select()
      .from(flashcards)
      .where(and(eq(flashcards.userId, auth.user.id), isNull(flashcards.deletedAt)))
      .limit(40),
    db
      .select()
      .from(learningActivities)
      .where(
        and(
          eq(learningActivities.userId, auth.user.id),
          inArray(learningActivities.activityType, [
            "arcade_match",
            "arcade_tf",
            "arcade_survival",
            "arcade_fill",
          ])
        )
      )
      .orderBy(desc(learningActivities.createdAt))
      .limit(40),
    db.select().from(profiles).where(eq(profiles.userId, auth.user.id)).limit(1),
  ]);

  const personalBests: Record<string, number> = {
    arcade_match: 0,
    arcade_tf: 0,
    arcade_survival: 0,
    arcade_fill: 0,
  };
  for (const row of history) {
    if (row.score > (personalBests[row.activityType] ?? 0)) {
      personalBests[row.activityType] = row.score;
    }
  }

  return NextResponse.json({
    cards: cardPool,
    history,
    personalBests,
    xp: profRows[0]?.xp ?? 0,
    streakDays: profRows[0]?.streakDays ?? 0,
  });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = submitArcadeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid arcade score payload" }, { status: 400 });
  }

  const xpEarned = Math.max(10, Math.round(parsed.data.score / 10));
  const stats = await recordLearningActivity({
    userId: auth.user.id,
    studySetId: parsed.data.studySetId ?? null,
    activityType: parsed.data.gameMode,
    score: parsed.data.score,
    maxScore: parsed.data.maxScore,
    xpEarned,
    durationSec: parsed.data.durationSec,
    metadata: { accuracyPct: parsed.data.accuracyPct },
  });

  if (parsed.data.studySetId && parsed.data.accuracyPct >= 75) {
    const db = await getDb();
    await db
      .update(knowledgeConcepts)
      .set({ masteryPct: Math.round(parsed.data.accuracyPct), isWeak: false, updatedAt: new Date() })
      .where(
        and(
          eq(knowledgeConcepts.studySetId, parsed.data.studySetId),
          eq(knowledgeConcepts.userId, auth.user.id)
        )
      );
  }

  return NextResponse.json({ ok: true, xpEarned, ...stats }, { status: 201 });
}
