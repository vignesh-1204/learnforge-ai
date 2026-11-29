import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  achievements,
  calendarEvents,
  knowledgeConcepts,
  profiles,
  studyPlans,
} from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { calculateUserExamReadiness, recordLearningActivity } from "@/lib/planner/readiness";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const plannerActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_plan"),
    studySetId: z.string().nullable().optional(),
    title: z.string().min(1).max(140),
    examDate: z.string().nullable().optional(),
    dailyMinutes: z.number().int().min(15).max(360).default(45),
    topics: z.array(z.string().min(1)).default([]),
  }),
  z.object({
    action: z.literal("toggle_syllabus_item"),
    planId: z.string().min(1),
    itemId: z.string().min(1),
  }),
  z.object({
    action: z.literal("reschedule_event"),
    eventId: z.string().min(1),
    startAt: z.string(),
    endAt: z.string(),
  }),
  z.object({
    action: z.literal("toggle_event_complete"),
    eventId: z.string().min(1),
  }),
]);

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const [plans, events, earnedAchievements, profRows, weakConcepts, readiness] = await Promise.all([
    db
      .select()
      .from(studyPlans)
      .where(eq(studyPlans.userId, auth.user.id))
      .orderBy(desc(studyPlans.updatedAt)),
    db
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.userId, auth.user.id))
      .orderBy(asc(calendarEvents.startAt)),
    db
      .select()
      .from(achievements)
      .where(eq(achievements.userId, auth.user.id))
      .orderBy(desc(achievements.unlockedAt)),
    db.select().from(profiles).where(eq(profiles.userId, auth.user.id)).limit(1),
    db
      .select()
      .from(knowledgeConcepts)
      .where(and(eq(knowledgeConcepts.userId, auth.user.id), eq(knowledgeConcepts.isWeak, true))),
    calculateUserExamReadiness(auth.user.id),
  ]);

  return NextResponse.json({
    plans,
    events,
    achievements: earnedAchievements,
    profile: profRows[0] ?? null,
    weakTopics: weakConcepts,
    readiness,
  });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = plannerActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid planner request" }, { status: 400 });
  }

  const db = await getDb();
  const data = parsed.data;

  if (data.action === "create_plan") {
    const planId = crypto.randomUUID();
    const examDate = data.examDate ? new Date(data.examDate) : null;
    const topics =
      data.topics.length > 0
        ? data.topics
        : ["Foundational Definitions", "Worked Mechanisms", "Timed Practice Synthesis"];

    const syllabus = topics.map((topic, idx) => ({
      id: `syl-${idx + 1}`,
      topic: topic.trim(),
      targetDate: new Date(Date.now() + (idx + 1) * 86_400_000).toISOString().slice(0, 10),
      completed: false,
    }));

    await db.insert(studyPlans).values({
      id: planId,
      userId: auth.user.id,
      studySetId: data.studySetId ?? null,
      title: data.title.trim(),
      examDate,
      syllabusJson: syllabus,
      dailyMinutes: data.dailyMinutes,
    });

    // Prioritize any weak topics from Knowledge Graph at the front of the schedule
    const weakRows = await db
      .select()
      .from(knowledgeConcepts)
      .where(and(eq(knowledgeConcepts.userId, auth.user.id), eq(knowledgeConcepts.isWeak, true)))
      .limit(4);

    const scheduleTopics = [
      ...weakRows.map((w) => ({ topic: `Weak Topic Focus: ${w.label}`, priority: "high" })),
      ...syllabus.map((s) => ({ topic: s.topic, priority: "medium" })),
    ].slice(0, 7);

    for (let i = 0; i < scheduleTopics.length; i++) {
      const start = new Date();
      start.setDate(start.getDate() + i);
      start.setHours(18, 0, 0, 0);
      const end = new Date(start.getTime() + data.dailyMinutes * 60_000);

      await db.insert(calendarEvents).values({
        id: crypto.randomUUID(),
        studyPlanId: planId,
        userId: auth.user.id,
        studySetId: data.studySetId ?? null,
        title: `${data.title.trim()}: ${scheduleTopics[i].topic}`,
        eventType: "study_block",
        startAt: start,
        endAt: end,
        topic: scheduleTopics[i].topic,
        priority: scheduleTopics[i].priority,
      });
    }

    if (examDate) {
      await db.insert(calendarEvents).values({
        id: crypto.randomUUID(),
        studyPlanId: planId,
        userId: auth.user.id,
        studySetId: data.studySetId ?? null,
        title: `EXAM: ${data.title.trim()}`,
        eventType: "exam",
        startAt: examDate,
        endAt: new Date(examDate.getTime() + 90 * 60_000),
        topic: "Exam Milestone",
        priority: "high",
      });
    }

    const [created] = await db.select().from(studyPlans).where(eq(studyPlans.id, planId));
    return NextResponse.json({ plan: created }, { status: 201 });
  }

  if (data.action === "toggle_syllabus_item") {
    const rows = await db
      .select()
      .from(studyPlans)
      .where(and(eq(studyPlans.id, data.planId), eq(studyPlans.userId, auth.user.id)))
      .limit(1);
    if (rows.length === 0) return NextResponse.json({ error: "Plan not found" }, { status: 404 });

    const nextSyllabus = rows[0].syllabusJson.map((item) =>
      item.id === data.itemId ? { ...item, completed: !item.completed } : item
    );
    await db
      .update(studyPlans)
      .set({ syllabusJson: nextSyllabus, updatedAt: new Date() })
      .where(eq(studyPlans.id, data.planId));

    return NextResponse.json({ syllabus: nextSyllabus });
  }

  if (data.action === "reschedule_event") {
    const updated = await db
      .update(calendarEvents)
      .set({
        startAt: new Date(data.startAt),
        endAt: new Date(data.endAt),
        updatedAt: new Date(),
      })
      .where(and(eq(calendarEvents.id, data.eventId), eq(calendarEvents.userId, auth.user.id)))
      .returning();
    if (updated.length === 0) return NextResponse.json({ error: "Event not found" }, { status: 404 });
    return NextResponse.json({ event: updated[0] });
  }

  // toggle_event_complete
  const evRows = await db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, data.eventId), eq(calendarEvents.userId, auth.user.id)))
    .limit(1);
  if (evRows.length === 0) return NextResponse.json({ error: "Event not found" }, { status: 404 });
  const nextDone = !evRows[0].completed;

  await db
    .update(calendarEvents)
    .set({ completed: nextDone, updatedAt: new Date() })
    .where(eq(calendarEvents.id, data.eventId));

  if (nextDone) {
    await recordLearningActivity({
      userId: auth.user.id,
      studySetId: evRows[0].studySetId,
      activityType: "study_block",
      score: 100,
      maxScore: 100,
      xpEarned: 20,
      durationSec: 1800,
    });
  }

  return NextResponse.json({ ok: true, completed: nextDone });
}
