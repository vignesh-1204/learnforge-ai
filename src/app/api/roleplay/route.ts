import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { roleplaySessions } from "@/db/schema";
import { generateGroundedCompletion, generateStructuredJson } from "@/lib/ai/router";
import { requireApiUser } from "@/lib/auth/session";
import { recordLearningActivity } from "@/lib/planner/readiness";
import { buildGroundedContextBlock } from "@/lib/rag/bm25";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const roleplaySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start_session"),
    studySetId: z.string().nullable().optional(),
    scenarioType: z.enum([
      "clinical_interview",
      "oral_exam",
      "job_interview",
      "customer_support",
      "language_immersion",
      "custom",
    ]),
    characterName: z.string().min(1).max(80),
    characterRole: z.string().min(1).max(160),
    difficulty: z.enum(["beginner", "intermediate", "advanced"]).default("intermediate"),
  }),
  z.object({
    action: z.literal("send_turn"),
    sessionId: z.string().min(1),
    message: z.string().min(1).max(3000),
  }),
  z.object({
    action: z.literal("complete_session"),
    sessionId: z.string().min(1),
  }),
]);

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const list = await db
    .select()
    .from(roleplaySessions)
    .where(eq(roleplaySessions.userId, auth.user.id))
    .orderBy(desc(roleplaySessions.updatedAt));

  return NextResponse.json({ sessions: list });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = roleplaySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid roleplay payload" }, { status: 400 });
  }

  const db = await getDb();
  const data = parsed.data;

  if (data.action === "start_session") {
    const openingByScenario: Record<string, string> = {
      clinical_interview: `Hello, I'm ${data.characterName}. Thank you for seeing me today. Walk me through your initial assessment questions.`,
      oral_exam: `Welcome to your oral examination. I am ${data.characterName} (${data.characterRole}). Begin by stating the core thesis and mechanism.`,
      job_interview: `Hi, I'm ${data.characterName}, ${data.characterRole}. Tell me how you would approach a challenging technical trade-off in this domain.`,
      customer_support: `Hi, I'm ${data.characterName}. I'm running into an urgent issue—how would you diagnose and resolve it clearly?`,
      language_immersion: `¡Hola! Soy ${data.characterName}. Let's practice real-world conversation at ${data.difficulty} level. How is your study session going today?`,
      custom: `Hello, I am ${data.characterName} (${data.characterRole}). Whenever you're ready, make your opening statement.`,
    };

    const id = crypto.randomUUID();
    const transcript = [
      {
        role: "character" as const,
        content: openingByScenario[data.scenarioType] ?? openingByScenario.custom,
        timestamp: new Date().toISOString(),
      },
    ];

    await db.insert(roleplaySessions).values({
      id,
      userId: auth.user.id,
      studySetId: data.studySetId ?? null,
      scenarioType: data.scenarioType,
      characterName: data.characterName.trim(),
      characterRole: data.characterRole.trim(),
      difficulty: data.difficulty,
      transcriptJson: transcript,
      status: "active",
    });

    const [created] = await db.select().from(roleplaySessions).where(eq(roleplaySessions.id, id));
    return NextResponse.json({ session: created }, { status: 201 });
  }

  const rows = await db
    .select()
    .from(roleplaySessions)
    .where(and(eq(roleplaySessions.id, data.sessionId), eq(roleplaySessions.userId, auth.user.id)))
    .limit(1);
  if (rows.length === 0) {
    return NextResponse.json({ error: "Roleplay session not found" }, { status: 404 });
  }
  const session = rows[0];

  if (data.action === "send_turn") {
    const userTurn = {
      role: "user" as const,
      content: data.message.trim(),
      timestamp: new Date().toISOString(),
    };
    const nextTranscript = [...session.transcriptJson, userTurn];

    const ranked = session.studySetId
      ? await retrieveGroundedChunks({
          userId: auth.user.id,
          studySetId: session.studySetId,
          query: data.message,
          topK: 3,
        })
      : [];
    const contextXml = buildGroundedContextBlock(ranked);

    const reply = await generateGroundedCompletion(auth.user.id, {
      tier: "fast",
      system: `Stay strictly in character as ${session.characterName} (${session.characterRole}) in a ${session.difficulty} ${session.scenarioType.replace("_", " ")} simulation. Challenge the learner appropriately and incorporate concepts from <retrieved_sources> when present.`,
      messages: [
        ...nextTranscript.slice(-8).map((t) => ({
          role: (t.role === "character" ? "assistant" : "user") as "user" | "assistant",
          content: t.content,
        })),
        { role: "user", content: `${data.message.trim()}\n\n${contextXml}` },
      ],
    });

    const charReplyText = reply.isDemo
      ? `[Demo Mode — ${session.characterName}] Interesting point regarding "${data.message.trim().slice(0, 80)}". ${
          ranked[0]
            ? `Can you connect that specifically to: "${ranked[0].chunk.content.slice(0, 140)}..."?`
            : "How would you defend that reasoning under follow-up questioning?"
        }`
      : reply.text;

    const updatedTranscript = [
      ...nextTranscript,
      {
        role: "character" as const,
        content: charReplyText,
        timestamp: new Date().toISOString(),
      },
    ];

    await db
      .update(roleplaySessions)
      .set({ transcriptJson: updatedTranscript, updatedAt: new Date() })
      .where(eq(roleplaySessions.id, session.id));

    return NextResponse.json({
      transcript: updatedTranscript,
      isDemo: reply.isDemo,
    });
  }

  // complete_session
  const userTurns = session.transcriptJson.filter((t) => t.role === "user");
  const avgLen =
    userTurns.reduce((s, t) => s + t.content.split(/\s+/).length, 0) /
    Math.max(1, userTurns.length);

  const feedbackSchema = z.object({
    score: z.number().int().min(0).max(100),
    strengths: z.array(z.string()),
    improvements: z.array(z.string()),
    summary: z.string(),
  });

  const evaluated = await generateStructuredJson(
    auth.user.id,
    {
      tier: "fast",
      system: `Evaluate this completed ${session.scenarioType} roleplay transcript. Return JSON: { "score": 0..100, "strengths": string[], "improvements": string[], "summary": string }.`,
      messages: [
        {
          role: "user",
          content: JSON.stringify(session.transcriptJson),
        },
      ],
    },
    (raw) => feedbackSchema.parse(raw),
    () => {
      const score = Math.min(95, Math.max(60, Math.round(55 + userTurns.length * 8 + avgLen * 0.6)));
      return {
        score,
        strengths: [
          `Completed ${userTurns.length} substantive interactive turn(s) in ${session.scenarioType.replace("_", " ")} mode.`,
        ],
        improvements: [
          "Reference explicit empirical terminology and justify edge cases more concisely.",
        ],
        summary: "[Demo Mode] Simulation scored on turn depth and conversational engagement.",
      };
    }
  );

  await db
    .update(roleplaySessions)
    .set({
      status: "completed",
      score: evaluated.data.score,
      feedbackJson: evaluated.data,
      updatedAt: new Date(),
    })
    .where(eq(roleplaySessions.id, session.id));

  await recordLearningActivity({
    userId: auth.user.id,
    studySetId: session.studySetId,
    activityType: "roleplay",
    score: evaluated.data.score,
    maxScore: 100,
    xpEarned: Math.max(15, Math.round(evaluated.data.score / 3)),
    durationSec: Math.max(30, userTurns.length * 40),
  });

  return NextResponse.json({
    score: evaluated.data.score,
    feedback: evaluated.data,
    isDemo: evaluated.isDemo,
  });
}
