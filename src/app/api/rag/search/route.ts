import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { studySets } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const searchSchema = z.object({
  studySetId: z.string().min(1),
  query: z.string().min(1).max(1000),
  topK: z.number().int().min(1).max(20).optional(),
});

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = searchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid RAG search payload" }, { status: 400 });
  }

  const db = await getDb();
  const owned = await db
    .select({ id: studySets.id })
    .from(studySets)
    .where(
      and(
        eq(studySets.id, parsed.data.studySetId),
        eq(studySets.userId, auth.user.id),
        isNull(studySets.deletedAt)
      )
    )
    .limit(1);
  if (owned.length === 0) {
    return NextResponse.json({ error: "Study set not found" }, { status: 404 });
  }

  const ranked = await retrieveGroundedChunks({
    userId: auth.user.id,
    studySetId: parsed.data.studySetId,
    query: parsed.data.query,
    topK: parsed.data.topK ?? 8,
  });

  return NextResponse.json({
    results: ranked.map((r) => ({
      citation: r.citation,
      headingPath: r.chunk.headingPath,
      content: r.chunk.content,
      bm25Score: r.bm25Score,
      vectorScore: r.vectorScore,
      rrfScore: r.rrfScore,
    })),
  });
}
