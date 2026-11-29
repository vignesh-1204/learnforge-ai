import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { courses, flashcardDecks, folders, studySets } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const createStudySetSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(600).optional(),
  subjectTag: z.string().max(60).optional(),
  courseId: z.string().optional().nullable(),
  folderId: z.string().optional().nullable(),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const list = await db
    .select()
    .from(studySets)
    .where(and(eq(studySets.userId, auth.user.id), isNull(studySets.deletedAt)))
    .orderBy(desc(studySets.updatedAt));

  return NextResponse.json({ studySets: list });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createStudySetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid study set payload" }, { status: 400 });
  }

  const db = await getDb();

  if (parsed.data.courseId) {
    const c = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.id, parsed.data.courseId), eq(courses.userId, auth.user.id)))
      .limit(1);
    if (c.length === 0) return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  if (parsed.data.folderId) {
    const f = await db
      .select({ id: folders.id })
      .from(folders)
      .where(and(eq(folders.id, parsed.data.folderId), eq(folders.userId, auth.user.id)))
      .limit(1);
    if (f.length === 0) return NextResponse.json({ error: "Folder not found" }, { status: 404 });
  }

  const id = crypto.randomUUID();
  await db.insert(studySets).values({
    id,
    userId: auth.user.id,
    workspaceId: auth.user.workspaceId,
    courseId: parsed.data.courseId ?? null,
    folderId: parsed.data.folderId ?? null,
    title: parsed.data.title.trim(),
    description: parsed.data.description?.trim() ?? "",
    subjectTag: parsed.data.subjectTag?.trim() || "General",
  });

  // Automatically provision a default flashcard deck for this study set
  await db.insert(flashcardDecks).values({
    id: crypto.randomUUID(),
    studySetId: id,
    userId: auth.user.id,
    title: `${parsed.data.title.trim()} — Core Deck`,
    description: "Default spaced-repetition deck linked to this study set",
  });

  const [created] = await db.select().from(studySets).where(eq(studySets.id, id));
  return NextResponse.json({ studySet: created }, { status: 201 });
}
