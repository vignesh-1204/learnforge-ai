import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  examAttempts,
  knowledgeConcepts,
  questions,
  quizzes,
  studySets,
  type CitationRef,
} from "@/db/schema";
import { generateStructuredJson } from "@/lib/ai/router";
import { requireApiUser } from "@/lib/auth/session";
import { recordLearningActivity } from "@/lib/planner/readiness";
import { buildGroundedContextBlock } from "@/lib/rag/bm25";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const quizActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("generate_quiz"),
    studySetId: z.string().min(1),
    title: z.string().max(160).optional(),
    mode: z.enum(["practice", "timed_exam", "adaptive"]).default("practice"),
    count: z.number().int().min(2).max(20).default(6),
    timeLimitSec: z.number().int().min(60).max(10_800).nullable().optional(),
  }),
  z.object({
    action: z.literal("submit_attempt"),
    quizId: z.string().min(1),
    answers: z.record(z.string(), z.string()),
    flaggedIds: z.array(z.string()).default([]),
    durationSec: z.number().int().min(0).max(36_000).default(60),
  }),
  z.object({
    action: z.literal("moderate_question"),
    questionId: z.string().min(1),
    verificationStatus: z.enum(["ai_generated", "pending_review", "expert_verified"]),
    moderatorNote: z.string().max(400).optional(),
  }),
]);

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const studySetId = request.nextUrl.searchParams.get("studySetId");
  const db = await getDb();

  const [quizRows, attemptRows] = await Promise.all([
    studySetId
      ? db
          .select()
          .from(quizzes)
          .where(and(eq(quizzes.userId, auth.user.id), eq(quizzes.studySetId, studySetId)))
          .orderBy(desc(quizzes.createdAt))
      : db
          .select()
          .from(quizzes)
          .where(eq(quizzes.userId, auth.user.id))
          .orderBy(desc(quizzes.createdAt)),
    db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.userId, auth.user.id))
      .orderBy(desc(examAttempts.completedAt))
      .limit(30),
  ]);

  const quizIds = quizRows.map((q) => q.id);
  const allQuestions: Array<typeof questions.$inferSelect> = [];
  for (const qid of quizIds) {
    const q = await db
      .select()
      .from(questions)
      .where(eq(questions.quizId, qid))
      .orderBy(asc(questions.position));
    allQuestions.push(...q);
  }

  return NextResponse.json({
    quizzes: quizRows,
    questions: allQuestions,
    attempts: attemptRows,
  });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = quizActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid quiz request" }, { status: 400 });
  }

  const db = await getDb();
  const data = parsed.data;

  if (data.action === "moderate_question") {
    const qRows = await db
      .select()
      .from(questions)
      .where(and(eq(questions.id, data.questionId), eq(questions.userId, auth.user.id)))
      .limit(1);
    if (qRows.length === 0) return NextResponse.json({ error: "Question not found" }, { status: 404 });

    await db
      .update(questions)
      .set({
        verificationStatus: data.verificationStatus,
        moderatorNote: data.moderatorNote?.trim() ?? null,
      })
      .where(eq(questions.id, data.questionId));
    return NextResponse.json({ ok: true });
  }

  if (data.action === "generate_quiz") {
    const setRows = await db
      .select()
      .from(studySets)
      .where(
        and(
          eq(studySets.id, data.studySetId),
          eq(studySets.userId, auth.user.id),
          isNull(studySets.deletedAt)
        )
      )
      .limit(1);
    if (setRows.length === 0) return NextResponse.json({ error: "Study set not found" }, { status: 404 });
    const studySet = setRows[0];

    const ranked = await retrieveGroundedChunks({
      userId: auth.user.id,
      studySetId: studySet.id,
      query: `${studySet.title} core concepts definitions applications`,
      topK: Math.max(8, data.count),
    });
    const contextXml = buildGroundedContextBlock(ranked);

    const quizGenSchema = z.object({
      questions: z.array(
        z.object({
          questionType: z.enum(["mcq", "true_false", "short_answer", "fill_blank"]),
          sectionTitle: z.string().default("Section 1"),
          topic: z.string().default(studySet.subjectTag || "General"),
          difficulty: z.number().int().min(1).max(5).default(3),
          prompt: z.string(),
          options: z.array(z.string()).default([]),
          correctAnswer: z.string(),
          explanation: z.string(),
          citationId: z.string().optional(),
        })
      ),
    });

    const fallbackQuiz = () => {
      const types = ["mcq", "true_false", "fill_blank", "short_answer"] as const;
      const count = data.count;
      return {
        questions: Array.from({ length: count }, (_, idx) => {
          const r = ranked[idx % Math.max(1, ranked.length)];
          const qType = types[idx % types.length];
          const sectionTitle = idx < Math.ceil(count / 2) ? "Foundations" : "Applied Recall";
          if (!r) {
            return {
              questionType: "mcq" as const,
              sectionTitle,
              topic: studySet.title,
              difficulty: 2,
              prompt: `Which practice best aligns with active recall for ${studySet.title}?`,
              options: [
                "Testing retrieval before re-reading",
                "Passive highlighting only",
                "Skipping spaced intervals",
                "Ignoring source citations",
              ],
              correctAnswer: "Testing retrieval before re-reading",
              explanation: "Active retrieval strengthens memory stability.",
            };
          }
          const snippet = r.chunk.content.split(/(?<=[.!?])\s+/)[0] ?? r.chunk.content.slice(0, 140);
          const keyWord =
            snippet
              .split(/\s+/)
              .find((w) => w.length > 5 && /^[a-zA-Z]+$/.test(w)) ?? "concept";

          if (qType === "true_false") {
            return {
              questionType: "true_false" as const,
              sectionTitle,
              topic: r.chunk.headingPath || studySet.title,
              difficulty: Math.min(5, (idx % 4) + 1),
              prompt: `True or False: According to ${r.citation.documentTitle} (Page ${r.citation.pageNumber}), "${snippet}"`,
              options: ["True", "False"],
              correctAnswer: "True",
              explanation: `Directly stated on Page ${r.citation.pageNumber} [${r.citation.citationId}].`,
              citationId: r.citation.citationId,
            };
          }
          if (qType === "fill_blank") {
            return {
              questionType: "fill_blank" as const,
              sectionTitle,
              topic: r.chunk.headingPath || studySet.title,
              difficulty: Math.min(5, (idx % 4) + 2),
              prompt: `Complete the statement from Page ${r.citation.pageNumber}: "${snippet.replace(keyWord, "______")}"`,
              options: [],
              correctAnswer: keyWord,
              explanation: `The missing term from Page ${r.citation.pageNumber} is "${keyWord}".`,
              citationId: r.citation.citationId,
            };
          }
          if (qType === "short_answer") {
            return {
              questionType: "short_answer" as const,
              sectionTitle,
              topic: r.chunk.headingPath || studySet.title,
              difficulty: 4,
              prompt: `Summarize the mechanism described in ${r.citation.documentTitle} (Page ${r.citation.pageNumber}) regarding "${keyWord}".`,
              options: [],
              correctAnswer: keyWord,
              explanation: `${snippet} [${r.citation.citationId}]`,
              citationId: r.citation.citationId,
            };
          }
          return {
            questionType: "mcq" as const,
            sectionTitle,
            topic: r.chunk.headingPath || studySet.title,
            difficulty: Math.min(5, (idx % 4) + 1),
            prompt: `Based on ${r.citation.documentTitle} (Page ${r.citation.pageNumber}), which statement matches the source material?`,
            options: [
              snippet.slice(0, 120),
              "The mechanism operates purely without causal dependencies.",
              "Source evidence explicitly contradicts this section.",
              "None of the concepts apply outside theoretical bounds.",
            ],
            correctAnswer: snippet.slice(0, 120),
            explanation: `Supported by Page ${r.citation.pageNumber} [${r.citation.citationId}].`,
            citationId: r.citation.citationId,
          };
        }),
      };
    };

    const generated = await generateStructuredJson(
      auth.user.id,
      {
        tier: "fast",
        system: `Generate ${data.count} mixed-format exam questions (mcq, true_false, short_answer, fill_blank) grounded strictly in <retrieved_sources>. Return JSON: { "questions": [{ "questionType", "sectionTitle", "topic", "difficulty": 1..5, "prompt", "options": string[], "correctAnswer", "explanation", "citationId" }] }.`,
        messages: [{ role: "user", content: contextXml }],
      },
      (raw) => quizGenSchema.parse(raw),
      fallbackQuiz
    );

    const quizId = crypto.randomUUID();
    const sections = Array.from(new Set(generated.data.questions.map((q) => q.sectionTitle))).map(
      (title, idx) => ({
        id: `sec-${idx + 1}`,
        title,
        timeLimitSec: data.mode === "timed_exam" ? 300 : undefined,
      })
    );

    await db.insert(quizzes).values({
      id: quizId,
      studySetId: studySet.id,
      userId: auth.user.id,
      title: data.title?.trim() || `${studySet.title} — ${data.mode.replace("_", " ")} Assessment`,
      mode: data.mode,
      timeLimitSec: data.timeLimitSec ?? (data.mode === "timed_exam" ? data.count * 90 : null),
      sectionsJson: sections,
    });

    const citById = new Map(ranked.map((r) => [r.citation.citationId, r.citation]));
    for (let i = 0; i < generated.data.questions.length; i++) {
      const q = generated.data.questions[i];
      const cit: CitationRef[] =
        q.citationId && citById.has(q.citationId)
          ? [citById.get(q.citationId)!]
          : ranked[0]
          ? [ranked[0].citation]
          : [];
      await db.insert(questions).values({
        id: crypto.randomUUID(),
        quizId,
        userId: auth.user.id,
        questionType: q.questionType,
        sectionTitle: q.sectionTitle,
        topic: q.topic,
        difficulty: q.difficulty,
        prompt: q.prompt,
        optionsJson: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        citationsJson: cit,
        // Never mark AI-generated questions as expert_verified automatically
        verificationStatus: "ai_generated",
        position: i,
      });
    }

    const [createdQuiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    const createdQuestions = await db
      .select()
      .from(questions)
      .where(eq(questions.quizId, quizId))
      .orderBy(asc(questions.position));

    return NextResponse.json(
      { quiz: createdQuiz, questions: createdQuestions, isDemo: generated.isDemo },
      { status: 201 }
    );
  }

  // submit_attempt
  const quizRows = await db
    .select()
    .from(quizzes)
    .where(and(eq(quizzes.id, data.quizId), eq(quizzes.userId, auth.user.id)))
    .limit(1);
  if (quizRows.length === 0) return NextResponse.json({ error: "Quiz not found" }, { status: 404 });
  const quiz = quizRows[0];

  const qRows = await db
    .select()
    .from(questions)
    .where(eq(questions.quizId, quiz.id))
    .orderBy(asc(questions.position));

  let correctCount = 0;
  const weakTopicsSet = new Set<string>();
  const itemResults = qRows.map((q) => {
    const userAns = (data.answers[q.id] ?? "").trim();
    const expected = q.correctAnswer.trim();
    let isCorrect = false;
    if (q.questionType === "short_answer") {
      // Check key-term overlap for short answers
      const expectedTokens = expected
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3);
      const userLower = userAns.toLowerCase();
      isCorrect =
        userAns.length >= 6 &&
        (expectedTokens.length === 0 ||
          expectedTokens.some((tok) => userLower.includes(tok)));
    } else {
      isCorrect = userAns.toLowerCase() === expected.toLowerCase();
    }

    if (isCorrect) {
      correctCount++;
    } else {
      weakTopicsSet.add(q.topic);
    }

    return {
      questionId: q.id,
      isCorrect,
      userAnswer: userAns,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      citations: q.citationsJson,
      topic: q.topic,
      verificationStatus: q.verificationStatus,
    };
  });

  const totalCount = Math.max(1, qRows.length);
  const scorePct = Math.round((correctCount / totalCount) * 1000) / 10;
  const weakTopics = Array.from(weakTopicsSet);

  const attemptId = crypto.randomUUID();
  await db.insert(examAttempts).values({
    id: attemptId,
    quizId: quiz.id,
    userId: auth.user.id,
    answersJson: data.answers,
    flaggedIdsJson: data.flaggedIds,
    scorePct,
    correctCount,
    totalCount: qRows.length,
    durationSec: data.durationSec,
    weakTopicsJson: weakTopics,
  });

  if (quiz.studySetId && weakTopics.length > 0) {
    for (const wt of weakTopics) {
      await db
        .update(knowledgeConcepts)
        .set({ isWeak: true, updatedAt: new Date() })
        .where(
          and(
            eq(knowledgeConcepts.studySetId, quiz.studySetId),
            eq(knowledgeConcepts.userId, auth.user.id),
            eq(knowledgeConcepts.label, wt)
          )
        );
    }
  }

  await recordLearningActivity({
    userId: auth.user.id,
    studySetId: quiz.studySetId,
    activityType: "quiz",
    score: correctCount,
    maxScore: qRows.length,
    xpEarned: Math.max(10, Math.round(scorePct / 4)),
    durationSec: data.durationSec,
    metadata: { quizId: quiz.id, scorePct, weakTopics },
  });

  return NextResponse.json({
    attemptId,
    scorePct,
    correctCount,
    totalCount: qRows.length,
    weakTopics,
    results: itemResults,
    recommendations:
      weakTopics.length > 0
        ? `Review ${weakTopics.join(", ")} using Nova Socratic Tutor or targeted flashcards.`
        : "Strong performance across all tested topics.",
  });
}
