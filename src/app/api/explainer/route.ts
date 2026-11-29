import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { studySets, visualExplainers } from "@/db/schema";
import { generateStructuredJson } from "@/lib/ai/router";
import { requireApiUser } from "@/lib/auth/session";
import { buildGroundedContextBlock } from "@/lib/rag/bm25";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const createExplainerSchema = z.object({
  studySetId: z.string().min(1),
  topic: z.string().min(1).max(160),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const list = await db
    .select()
    .from(visualExplainers)
    .where(eq(visualExplainers.userId, auth.user.id))
    .orderBy(desc(visualExplainers.createdAt));

  return NextResponse.json({ explainers: list });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createExplainerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid visual explainer payload" }, { status: 400 });
  }

  const db = await getDb();
  const setRows = await db
    .select()
    .from(studySets)
    .where(
      and(
        eq(studySets.id, parsed.data.studySetId),
        eq(studySets.userId, auth.user.id),
        isNull(studySets.deletedAt)
      )
    )
    .limit(1);
  if (setRows.length === 0) return NextResponse.json({ error: "Study set not found" }, { status: 404 });

  const ranked = await retrieveGroundedChunks({
    userId: auth.user.id,
    studySetId: parsed.data.studySetId,
    query: parsed.data.topic,
    topK: 5,
  });
  const contextXml = buildGroundedContextBlock(ranked);

  const sceneSchema = z.object({
    scenes: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          durationSec: z.number().min(3).max(20).default(6),
          caption: z.string(),
          narration: z.string(),
          elements: z.array(
            z.object({
              id: z.string(),
              kind: z.enum(["node", "arrow", "formula", "callout"]),
              x: z.number(),
              y: z.number(),
              w: z.number().optional(),
              h: z.number().optional(),
              x2: z.number().optional(),
              y2: z.number().optional(),
              label: z.string(),
              accent: z.string().optional(),
            })
          ),
        })
      )
      .min(2),
  });

  const fallbackScenes = () => ({
    scenes: [
      {
        id: "scene-1",
        title: `1. Core Input: ${parsed.data.topic}`,
        durationSec: 5,
        caption: ranked[0]?.chunk.content.slice(0, 110) || `Introducing ${parsed.data.topic}`,
        narration: `Scene one introduces ${parsed.data.topic} from your study material.`,
        elements: [
          { id: "n1", kind: "node" as const, x: 80, y: 140, w: 180, h: 72, label: parsed.data.topic.slice(0, 26), accent: "#4338CA" },
          { id: "a1", kind: "arrow" as const, x: 265, y: 176, x2: 375, y2: 176, label: "drives" },
          { id: "n2", kind: "node" as const, x: 380, y: 140, w: 200, h: 72, label: ranked[0]?.chunk.headingPath?.slice(0, 26) || "Mechanism", accent: "#059669" },
        ],
      },
      {
        id: "scene-2",
        title: "2. State Transition & Relationship",
        durationSec: 6,
        caption: ranked[1]?.chunk.content.slice(0, 110) || "Causal flow across components",
        narration: `Next, observe how the system transforms input into measurable output.`,
        elements: [
          { id: "n3", kind: "node" as const, x: 100, y: 90, w: 180, h: 64, label: "Input Signal", accent: "#4338CA" },
          { id: "f1", kind: "formula" as const, x: 320, y: 90, w: 240, h: 64, label: "Output = f(Context, State)", accent: "#D97706" },
          { id: "c1", kind: "callout" as const, x: 140, y: 210, w: 380, h: 76, label: ranked[0]?.citation.documentTitle ? `Source: ${ranked[0].citation.documentTitle} p.${ranked[0].citation.pageNumber}` : "Deterministic Diagram Scene" },
        ],
      },
      {
        id: "scene-3",
        title: "3. Synthesis & Exam Takeaway",
        durationSec: 5,
        caption: "Key invariant to verify under exam conditions",
        narration: `Finally, anchor this relationship to your active recall deck.`,
        elements: [
          { id: "n4", kind: "node" as const, x: 190, y: 120, w: 280, h: 86, label: `Mastery Target: ${parsed.data.topic.slice(0, 22)}`, accent: "#059669" },
        ],
      },
    ],
  });

  const generated = await generateStructuredJson<z.infer<typeof sceneSchema>>(
    auth.user.id,
    {
      tier: "fast",
      system: `Design a 3-scene deterministic 640x360 canvas animation explaining "${parsed.data.topic}". Return JSON: { "scenes": [{ "id", "title", "durationSec", "caption", "narration", "elements": [{ "id", "kind": "node"|"arrow"|"formula"|"callout", "x": 40..540, "y": 40..280, "w": 120..300, "h": 50..90, "x2", "y2", "label", "accent" }] }] }.`,
      messages: [{ role: "user", content: contextXml }],
    },
    (raw) => sceneSchema.parse(raw),
    fallbackScenes
  );

  const id = crypto.randomUUID();
  await db.insert(visualExplainers).values({
    id,
    userId: auth.user.id,
    studySetId: parsed.data.studySetId,
    title: `${parsed.data.topic.trim()} — Visual Explainer`,
    topic: parsed.data.topic.trim(),
    scenesJson: generated.data.scenes,
    isDemo: generated.isDemo,
  });

  const [created] = await db.select().from(visualExplainers).where(eq(visualExplainers.id, id));
  return NextResponse.json({ explainer: created }, { status: 201 });
}
