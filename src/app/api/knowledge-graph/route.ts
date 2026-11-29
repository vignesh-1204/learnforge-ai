import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { knowledgeConcepts } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const updateConceptSchema = z.object({
  conceptId: z.string().min(1),
  masteryPct: z.number().min(0).max(100),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const studySetId = request.nextUrl.searchParams.get("studySetId");
  if (!studySetId) return NextResponse.json({ error: "studySetId required" }, { status: 400 });

  const db = await getDb();
  const concepts = await db
    .select()
    .from(knowledgeConcepts)
    .where(and(eq(knowledgeConcepts.studySetId, studySetId), eq(knowledgeConcepts.userId, auth.user.id)));

  return NextResponse.json({ concepts });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = updateConceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid concept update" }, { status: 400 });
  }

  const db = await getDb();
  const updated = await db
    .update(knowledgeConcepts)
    .set({
      masteryPct: parsed.data.masteryPct,
      isWeak: parsed.data.masteryPct < 60,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(knowledgeConcepts.id, parsed.data.conceptId),
        eq(knowledgeConcepts.userId, auth.user.id)
      )
    )
    .returning();

  if (updated.length === 0) {
    return NextResponse.json({ error: "Concept not found" }, { status: 404 });
  }
  return NextResponse.json({ concept: updated[0] });
}
