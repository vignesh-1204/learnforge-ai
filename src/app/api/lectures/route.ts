import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  flashcardDecks,
  flashcards,
  fsrsStates,
  notes,
  questions,
  quizzes,
  studySets,
} from "@/db/schema";
import { generateGroundedCompletion, generateStructuredJson, loadUserModelRouterConfig } from "@/lib/ai/router";
import { requireApiUser } from "@/lib/auth/session";
import { createInitialFsrsState } from "@/lib/fsrs/scheduler";
import { ingestPreparedPagesDirectly } from "@/lib/ingestion/pipeline";
import { recordLearningActivity } from "@/lib/planner/readiness";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const lectureActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("structure_live_chunk"),
    text: z.string().min(1).max(8000),
    elapsedSec: z.number().min(0),
  }),
  z.object({
    action: z.literal("mid_lecture_qa"),
    question: z.string().min(1).max(1000),
    transcriptContext: z.string().max(15000),
  }),
  z.object({
    action: z.literal("finalize_lecture"),
    studySetId: z.string().min(1),
    title: z.string().min(1).max(160),
    segments: z
      .array(
        z.object({
          startSec: z.number().min(0),
          endSec: z.number().min(0),
          text: z.string().min(1),
        })
      )
      .min(1),
  }),
]);

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    const audio = form?.get("audio");
    if (!(audio instanceof Blob)) {
      return NextResponse.json({ error: "Audio chunk blob required" }, { status: 400 });
    }
    const cfg = await loadUserModelRouterConfig(auth.user.id);
    const openaiKey = cfg.apiKeys.openai || process.env.OPENAI_API_KEY?.trim();
    if (!openaiKey) {
      return NextResponse.json({
        transcript: "",
        isDemo: true,
        notice: "No server Whisper key configured; using browser live speech recognition.",
      });
    }
    try {
      const fd = new FormData();
      fd.append("model", "whisper-1");
      fd.append("file", audio, "lecture-chunk.webm");
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiKey}` },
        body: fd,
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) throw new Error(`Whisper error ${res.status}`);
      const data = (await res.json()) as { text?: string };
      return NextResponse.json({ transcript: data.text ?? "", isDemo: false });
    } catch {
      return NextResponse.json({
        transcript: "",
        isDemo: true,
        notice: "Audio transcription service unavailable; fallback to browser speech recognition.",
      });
    }
  }

  const body = await request.json().catch(() => null);
  const parsed = lectureActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid lecture studio payload" }, { status: 400 });
  }
  const data = parsed.data;

  if (data.action === "structure_live_chunk") {
    const words = data.text.trim().split(/\s+/);
    const candidateTerms = Array.from(
      new Set(
        words
          .map((w) => w.replace(/[^a-zA-Z0-9-]/g, ""))
          .filter((w) => w.length >= 6 && /^[A-Z]/.test(w))
      )
    ).slice(0, 6);

    const structured = await generateStructuredJson(
      auth.user.id,
      {
        tier: "fast",
        system: `Extract concise live lecture bullet notes and up to 5 key technical terms from the spoken segment as JSON: { "bullets": string[], "keyTerms": string[] }.`,
        messages: [{ role: "user", content: data.text }],
      },
      (raw) =>
        z
          .object({
            bullets: z.array(z.string()),
            keyTerms: z.array(z.string()),
          })
          .parse(raw),
      () => ({
        bullets: [data.text.trim().slice(0, 220)],
        keyTerms: candidateTerms,
      })
    );

    return NextResponse.json({
      elapsedSec: data.elapsedSec,
      bullets: structured.data.bullets,
      keyTerms: structured.data.keyTerms,
      isDemo: structured.isDemo,
    });
  }

  if (data.action === "mid_lecture_qa") {
    const ai = await generateGroundedCompletion(auth.user.id, {
      tier: "fast",
      system:
        "Answer the student's mid-lecture question directly using the live lecture transcript provided. State clearly if the lecturer hasn't covered it yet.",
      messages: [
        {
          role: "user",
          content: `Live Transcript So Far:\n${data.transcriptContext}\n\nStudent Question: ${data.question}`,
        },
      ],
    });
    return NextResponse.json({
      answer: ai.isDemo
        ? `[Demo Mode] Based on the live transcript so far: ${data.transcriptContext.slice(-260)}`
        : ai.text,
      isDemo: ai.isDemo,
    });
  }

  // finalize_lecture
  const db = await getDb();
  const ownedSet = await db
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
  if (ownedSet.length === 0) {
    return NextResponse.json({ error: "Study set not found" }, { status: 404 });
  }

  const pages = data.segments.map((seg, i) => ({
    pageNumber: i + 1,
    label: `${Math.floor(seg.startSec / 60)}:${String(Math.floor(seg.startSec % 60)).padStart(2, "0")}`,
    textContent: seg.text,
    ocrUsed: false,
    startSec: seg.startSec,
    endSec: seg.endSec,
  }));

  const ingested = await ingestPreparedPagesDirectly({
    userId: auth.user.id,
    studySetId: data.studySetId,
    title: data.title.trim(),
    sourceType: "txt",
    pages,
  });

  const fullText = data.segments.map((s) => s.text).join("\n");
  const summaryCompletion = await generateGroundedCompletion(auth.user.id, {
    tier: "fast",
    system: "Produce a crisp structured post-lecture summary with headings and key takeaways.",
    messages: [{ role: "user", content: fullText }],
  });

  const noteId = crypto.randomUUID();
  const noteBody = summaryCompletion.isDemo
    ? `## Post-Lecture Summary (Demo Mode)\n\n${data.segments
        .map(
          (s) =>
            `- **[${Math.floor(s.startSec / 60)}:${String(Math.floor(s.startSec % 60)).padStart(2, "0")}]** ${s.text}`
        )
        .join("\n")}`
    : summaryCompletion.text;

  await db.insert(notes).values({
    id: noteId,
    studySetId: data.studySetId,
    userId: auth.user.id,
    title: `${data.title.trim()} — Lecture Summary`,
    depthMode: "standard",
    contentMarkdown: noteBody,
    citationsJson: [],
    highlightsJson: [],
    providerLabel: summaryCompletion.provider,
    isDemo: summaryCompletion.isDemo,
  });

  // Create lecture flashcards & quick quiz
  const deckId = crypto.randomUUID();
  await db.insert(flashcardDecks).values({
    id: deckId,
    studySetId: data.studySetId,
    userId: auth.user.id,
    title: `${data.title.trim()} — Lecture Deck`,
    description: "Auto-generated from Live Lecture Studio",
  });

  const sampleSegs = data.segments.slice(0, 4);
  for (let i = 0; i < sampleSegs.length; i++) {
    const cardId = crypto.randomUUID();
    const seg = sampleSegs[i];
    await db.insert(flashcards).values({
      id: cardId,
      deckId,
      userId: auth.user.id,
      cardType: "basic",
      front: `What key idea was covered at ${Math.floor(seg.startSec / 60)}:${String(Math.floor(seg.startSec % 60)).padStart(2, "0")} in "${data.title.trim()}"?`,
      back: seg.text.slice(0, 260),
      position: i,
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
  }

  const quizId = crypto.randomUUID();
  await db.insert(quizzes).values({
    id: quizId,
    studySetId: data.studySetId,
    userId: auth.user.id,
    title: `${data.title.trim()} — Post-Lecture Check`,
    mode: "practice",
  });

  await db.insert(questions).values({
    id: crypto.randomUUID(),
    quizId,
    userId: auth.user.id,
    questionType: "true_false",
    sectionTitle: "Post-Lecture Review",
    topic: data.title.trim(),
    difficulty: 2,
    prompt: `True or False: The lecture "${data.title.trim()}" explicitly discussed "${data.segments[0].text.slice(0, 90)}..."`,
    optionsJson: ["True", "False"],
    correctAnswer: "True",
    explanation: `Recorded at 0:00 in the lecture transcript.`,
    verificationStatus: "ai_generated",
    position: 0,
  });

  await recordLearningActivity({
    userId: auth.user.id,
    studySetId: data.studySetId,
    activityType: "lecture",
    score: 100,
    maxScore: 100,
    xpEarned: 35,
    durationSec: Math.round(data.segments.at(-1)?.endSec ?? 60),
  });

  return NextResponse.json(
    {
      ok: true,
      documentId: ingested.documentId,
      noteId,
      deckId,
      quizId,
    },
    { status: 201 }
  );
}
