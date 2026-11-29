import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  documentPages,
  documents,
  extractedFigures,
  flashcardDecks,
  ingestionJobs,
  knowledgeConcepts,
  notes,
  quizzes,
  studySets,
  tutorSessions,
} from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const patchStudySetSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  description: z.string().max(600).optional(),
  subjectTag: z.string().max(60).optional(),
  courseId: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
  isFavorite: z.boolean().optional(),
  restore: z.boolean().optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const db = await getDb();

  const setRows = await db
    .select()
    .from(studySets)
    .where(and(eq(studySets.id, id), eq(studySets.userId, auth.user.id)))
    .limit(1);

  if (setRows.length === 0) {
    return NextResponse.json({ error: "Study set not found" }, { status: 404 });
  }
  const studySet = setRows[0];

  const [
    docRows,
    noteRows,
    deckRows,
    quizRows,
    sessionRows,
    conceptRows,
  ] = await Promise.all([
    db
      .select()
      .from(documents)
      .where(and(eq(documents.studySetId, id), isNull(documents.deletedAt)))
      .orderBy(desc(documents.createdAt)),
    db
      .select()
      .from(notes)
      .where(and(eq(notes.studySetId, id), isNull(notes.deletedAt)))
      .orderBy(desc(notes.updatedAt)),
    db
      .select()
      .from(flashcardDecks)
      .where(and(eq(flashcardDecks.studySetId, id), isNull(flashcardDecks.deletedAt))),
    db
      .select()
      .from(quizzes)
      .where(eq(quizzes.studySetId, id))
      .orderBy(desc(quizzes.createdAt)),
    db
      .select()
      .from(tutorSessions)
      .where(eq(tutorSessions.studySetId, id))
      .orderBy(desc(tutorSessions.updatedAt)),
    db
      .select()
      .from(knowledgeConcepts)
      .where(eq(knowledgeConcepts.studySetId, id)),
  ]);

  const docIds = docRows.map((d) => d.id);
  const jobs: Array<typeof ingestionJobs.$inferSelect> = [];
  const figures: Array<typeof extractedFigures.$inferSelect> = [];
  const pagesPreview: Array<typeof documentPages.$inferSelect> = [];

  for (const docId of docIds) {
    const [jRows, fRows, pRows] = await Promise.all([
      db.select().from(ingestionJobs).where(eq(ingestionJobs.documentId, docId)),
      db.select().from(extractedFigures).where(eq(extractedFigures.documentId, docId)),
      db
        .select()
        .from(documentPages)
        .where(eq(documentPages.documentId, docId))
        .limit(40),
    ]);
    jobs.push(...jRows);
    figures.push(...fRows);
    pagesPreview.push(...pRows);
  }

  return NextResponse.json({
    studySet,
    documents: docRows,
    ingestionJobs: jobs,
    figures,
    pagesPreview,
    notes: noteRows,
    decks: deckRows,
    quizzes: quizRows,
    tutorSessions: sessionRows,
    concepts: conceptRows,
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = patchStudySetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid study set update" }, { status: 400 });
  }

  const db = await getDb();
  const existing = await db
    .select()
    .from(studySets)
    .where(and(eq(studySets.id, id), eq(studySets.userId, auth.user.id)))
    .limit(1);

  if (existing.length === 0) {
    return NextResponse.json({ error: "Study set not found" }, { status: 404 });
  }

  await db
    .update(studySets)
    .set({
      ...(parsed.data.title !== undefined ? { title: parsed.data.title.trim() } : {}),
      ...(parsed.data.description !== undefined
        ? { description: parsed.data.description.trim() }
        : {}),
      ...(parsed.data.subjectTag !== undefined
        ? { subjectTag: parsed.data.subjectTag.trim() }
        : {}),
      ...(parsed.data.courseId !== undefined ? { courseId: parsed.data.courseId } : {}),
      ...(parsed.data.folderId !== undefined ? { folderId: parsed.data.folderId } : {}),
      ...(parsed.data.isFavorite !== undefined ? { isFavorite: parsed.data.isFavorite } : {}),
      ...(parsed.data.restore ? { deletedAt: null } : {}),
      version: existing[0].version + 1,
      updatedAt: new Date(),
    })
    .where(and(eq(studySets.id, id), eq(studySets.userId, auth.user.id)));

  const [updated] = await db.select().from(studySets).where(eq(studySets.id, id));
  return NextResponse.json({ studySet: updated });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const permanent = request.nextUrl.searchParams.get("permanent") === "true";

  const db = await getDb();
  const existing = await db
    .select({ id: studySets.id })
    .from(studySets)
    .where(and(eq(studySets.id, id), eq(studySets.userId, auth.user.id)))
    .limit(1);
  if (existing.length === 0) {
    return NextResponse.json({ error: "Study set not found" }, { status: 404 });
  }

  if (permanent) {
    await db
      .delete(studySets)
      .where(and(eq(studySets.id, id), eq(studySets.userId, auth.user.id)));
  } else {
    await db
      .update(studySets)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(studySets.id, id), eq(studySets.userId, auth.user.id)));
  }

  return NextResponse.json({ ok: true });
}
