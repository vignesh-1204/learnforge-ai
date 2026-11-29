import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { audioRecaps, studySets } from "@/db/schema";
import {
  generateGroundedCompletion,
  generateStructuredJson,
  loadUserModelRouterConfig,
} from "@/lib/ai/router";
import { requireApiUser } from "@/lib/auth/session";
import { buildGroundedContextBlock } from "@/lib/rag/bm25";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { buildStorageKey, getObjectBuffer, putObject } from "@/lib/storage";

const audioActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("generate_recap"),
    studySetId: z.string().min(1),
    title: z.string().max(140).optional(),
    format: z.enum(["single_host", "two_host"]).default("two_host"),
    durationTargetMin: z.union([z.literal(3), z.literal(10), z.literal(20)]).default(10),
    tone: z.enum(["exam_cram", "deep_intuition", "conversational"]).default("deep_intuition"),
    selectedChapters: z.array(z.string()).default([]),
  }),
  z.object({
    action: z.literal("update_progress"),
    recapId: z.string().min(1),
    resumeOffsetSec: z.number().min(0),
  }),
  z.object({
    action: z.literal("ask_timestamp"),
    recapId: z.string().min(1),
    timestampSec: z.number().min(0),
    question: z.string().min(1).max(1000),
  }),
]);

/**
 * Synthesizes a valid minimal PCM WAV file containing gentle tonal cues so
 * audio download & `<audio>` playback remain functional even when TTS keys are absent.
 */
function buildSilentCueWav(durationSec: number): Buffer {
  const sampleRate = 8000;
  const numSamples = Math.max(8000, Math.min(8000 * 15, Math.round(durationSec * sampleRate)));
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  // Subtle harmonic chime on first 0.5s so players show active waveform/duration
  for (let i = 0; i < numSamples; i++) {
    const env = i < 4000 ? Math.sin((Math.PI * i) / 4000) * 0.15 : 0;
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 32767 * env);
    buf.writeInt16LE(val, 44 + i * 2);
  }
  return buf;
}

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const downloadId = request.nextUrl.searchParams.get("downloadId");
  if (downloadId) {
    const rows = await db
      .select()
      .from(audioRecaps)
      .where(and(eq(audioRecaps.id, downloadId), eq(audioRecaps.userId, auth.user.id)))
      .limit(1);
    const recap = rows[0];
    if (!recap || !recap.audioStorageKey) {
      return NextResponse.json({ error: "Audio recap file not found" }, { status: 404 });
    }
    const buf = await getObjectBuffer(recap.audioStorageKey);
    if (!buf) return NextResponse.json({ error: "Audio binary missing" }, { status: 404 });
    const ext = recap.audioMimeType.includes("mpeg") ? "mp3" : "wav";
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": recap.audioMimeType,
        "Content-Disposition": `inline; filename="recap-${recap.id.slice(0, 8)}.${ext}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const list = await db
    .select()
    .from(audioRecaps)
    .where(eq(audioRecaps.userId, auth.user.id))
    .orderBy(desc(audioRecaps.createdAt));

  return NextResponse.json({ recaps: list });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = audioActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid audio recap request" }, { status: 400 });
  }

  const db = await getDb();
  const data = parsed.data;

  if (data.action === "update_progress") {
    await db
      .update(audioRecaps)
      .set({ resumeOffsetSec: data.resumeOffsetSec, updatedAt: new Date() })
      .where(and(eq(audioRecaps.id, data.recapId), eq(audioRecaps.userId, auth.user.id)));
    return NextResponse.json({ ok: true });
  }

  if (data.action === "ask_timestamp") {
    const rows = await db
      .select()
      .from(audioRecaps)
      .where(and(eq(audioRecaps.id, data.recapId), eq(audioRecaps.userId, auth.user.id)))
      .limit(1);
    if (rows.length === 0) return NextResponse.json({ error: "Audio recap not found" }, { status: 404 });
    const recap = rows[0];
    const nearby = recap.scriptJson.filter(
      (s) => Math.abs(s.startSec - data.timestampSec) <= 45
    );
    const segmentText =
      (nearby.length > 0 ? nearby : recap.scriptJson.slice(0, 2))
        .map((s) => `[${s.startSec}s - ${s.speaker}]: ${s.text}`)
        .join("\n") || "Recap intro";

    const ai = await generateGroundedCompletion(auth.user.id, {
      tier: "fast",
      system: "Answer the listener's question about the audio recap segment at the specified timestamp.",
      messages: [
        {
          role: "user",
          content: `Timestamp: ${data.timestampSec}s\nRelevant Segment:\n${segmentText}\n\nQuestion: ${data.question}`,
        },
      ],
    });
    return NextResponse.json({
      answer: ai.isDemo
        ? `[Demo Mode @ ${Math.round(data.timestampSec)}s] That segment covered: ${segmentText.slice(0, 220)}`
        : ai.text,
      isDemo: ai.isDemo,
    });
  }

  // generate_recap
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

  const chapterHint = data.selectedChapters.join(" ");
  const ranked = await retrieveGroundedChunks({
    userId: auth.user.id,
    studySetId: studySet.id,
    query: `${chapterHint} ${studySet.title} core concepts summary`,
    topK: 8,
  });
  const contextXml = buildGroundedContextBlock(ranked);

  const scriptSchema = z.object({
    script: z.array(
      z.object({
        speaker: z.string(),
        text: z.string(),
        chapter: z.string(),
      })
    ),
  });

  const targetTurns = data.durationTargetMin === 3 ? 4 : data.durationTargetMin === 10 ? 7 : 10;
  const fallbackScript = () => {
    const hosts = data.format === "two_host" ? ["Maya (Host)", "Dr. Lin (Expert)"] : ["Nova Narrator"];
    const baseChunks = ranked.length > 0 ? ranked : [];
    const items = Array.from({ length: Math.max(3, Math.min(targetTurns, Math.max(3, baseChunks.length))) }, (_, idx) => {
      const ch = baseChunks[idx % Math.max(1, baseChunks.length)];
      const speaker = hosts[idx % hosts.length];
      const chapter = ch?.chunk.headingPath || `Chapter ${idx + 1}`;
      const text = ch
        ? idx === 0
          ? `Welcome to this ${data.durationTargetMin}-minute ${data.tone.replace("_", " ")} recap of ${studySet.title}. Starting with ${chapter}: ${ch.chunk.content.slice(0, 200)}`
          : `Building on ${chapter}: ${ch.chunk.content.slice(0, 220)}`
        : `This ${data.durationTargetMin}-minute recap covers the active learning goals for ${studySet.title} in ${data.tone.replace("_", " ")} mode.`;
      return { speaker, text, chapter };
    });
    return { script: items };
  };

  const generated = await generateStructuredJson(
    auth.user.id,
    {
      tier: "fast",
      system: `Write a ${data.format === "two_host" ? "two-host dialogue (Maya and Dr. Lin)" : "single-host narration"} study podcast script (${targetTurns} turns, ${data.durationTargetMin}-min target, tone: ${data.tone}) grounded in <retrieved_sources>. Return JSON: { "script": [{ "speaker", "text", "chapter" }] }.`,
      messages: [{ role: "user", content: contextXml }],
    },
    (raw) => scriptSchema.parse(raw),
    fallbackScript
  );

  // Assign deterministic timestamps and chapter markers
  let cursorSec = 0;
  const timedScript = generated.data.script.map((seg) => {
    const words = seg.text.split(/\s+/).length;
    const estSec = Math.max(8, Math.round((words / 145) * 60));
    const item = {
      speaker: seg.speaker,
      text: seg.text,
      chapter: seg.chapter,
      startSec: cursorSec,
      endSec: cursorSec + estSec,
    };
    cursorSec += estSec;
    return item;
  });

  const markers: Array<{ label: string; timeSec: number }> = [];
  const seenCh = new Set<string>();
  for (const s of timedScript) {
    if (!seenCh.has(s.chapter)) {
      seenCh.add(s.chapter);
      markers.push({ label: s.chapter, timeSec: s.startSec });
    }
  }

  // Synthesize real OpenAI TTS MP3 if configured; otherwise real cue WAV + Web Speech playback
  const cfg = await loadUserModelRouterConfig(auth.user.id);
  const openaiKey = cfg.apiKeys.openai || process.env.OPENAI_API_KEY?.trim();
  let audioBuffer = buildSilentCueWav(Math.min(12, Math.max(4, cursorSec / 4)));
  let audioMime = "audio/wav";
  let isDemoAudio = generated.isDemo;

  if (openaiKey && cfg.voiceProvider === "openai") {
    try {
      const combinedText = timedScript.map((t) => `${t.speaker}: ${t.text}`).join("\n").slice(0, 3800);
      const ttsRes = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "tts-1",
          voice: data.format === "two_host" ? "nova" : "onyx",
          input: combinedText,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (ttsRes.ok) {
        audioBuffer = Buffer.from(await ttsRes.arrayBuffer());
        audioMime = "audio/mpeg";
        isDemoAudio = false;
      }
    } catch {
      // Fallback to WAV cue + Web Speech synthesis
    }
  }

  const recapId = crypto.randomUUID();
  const storageKey = buildStorageKey(
    auth.user.id,
    `audio-${studySet.id}`,
    `${recapId}.${audioMime === "audio/mpeg" ? "mp3" : "wav"}`
  );
  await putObject(storageKey, audioBuffer, audioMime);

  await db.insert(audioRecaps).values({
    id: recapId,
    userId: auth.user.id,
    studySetId: studySet.id,
    title: data.title?.trim() || `${studySet.title} — ${data.durationTargetMin}m ${data.tone.replace("_", " ")}`,
    format: data.format,
    durationTargetMin: data.durationTargetMin,
    tone: data.tone,
    selectedChaptersJson: data.selectedChapters,
    scriptJson: timedScript,
    markersJson: markers,
    audioStorageKey: storageKey,
    audioMimeType: audioMime,
    resumeOffsetSec: 0,
    isDemo: isDemoAudio,
  });

  const [created] = await db.select().from(audioRecaps).where(eq(audioRecaps.id, recapId));
  return NextResponse.json({ recap: created }, { status: 201 });
}
