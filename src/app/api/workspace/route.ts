import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, ilike, isNotNull, isNull, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  courses,
  documentChunks,
  documents,
  folders,
  learningActivities,
  notes,
  profiles,
  studySets,
} from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  const [
    profileRows,
    activeCourses,
    activeFolders,
    activeStudySets,
    trashedCourses,
    trashedStudySets,
    recentActivities,
  ] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.userId, auth.user.id)).limit(1),
    db
      .select()
      .from(courses)
      .where(and(eq(courses.userId, auth.user.id), isNull(courses.deletedAt)))
      .orderBy(desc(courses.updatedAt)),
    db
      .select()
      .from(folders)
      .where(and(eq(folders.userId, auth.user.id), isNull(folders.deletedAt)))
      .orderBy(desc(folders.updatedAt)),
    db
      .select()
      .from(studySets)
      .where(and(eq(studySets.userId, auth.user.id), isNull(studySets.deletedAt)))
      .orderBy(desc(studySets.updatedAt)),
    db
      .select()
      .from(courses)
      .where(and(eq(courses.userId, auth.user.id), isNotNull(courses.deletedAt))),
    db
      .select()
      .from(studySets)
      .where(and(eq(studySets.userId, auth.user.id), isNotNull(studySets.deletedAt))),
    db
      .select()
      .from(learningActivities)
      .where(eq(learningActivities.userId, auth.user.id))
      .orderBy(desc(learningActivities.createdAt))
      .limit(12),
  ]);

  let searchResults: {
    studySets: typeof activeStudySets;
    notes: Array<{ id: string; studySetId: string; title: string; depthMode: string }>;
    chunks: Array<{
      id: string;
      studySetId: string;
      documentId: string;
      pageNumber: number;
      snippet: string;
    }>;
  } | null = null;

  if (q.length >= 2) {
    const pattern = `%${q}%`;
    const [matchedSets, matchedNotes, matchedChunks] = await Promise.all([
      db
        .select()
        .from(studySets)
        .where(
          and(
            eq(studySets.userId, auth.user.id),
            isNull(studySets.deletedAt),
            or(ilike(studySets.title, pattern), ilike(studySets.description, pattern))
          )
        )
        .limit(12),
      db
        .select({
          id: notes.id,
          studySetId: notes.studySetId,
          title: notes.title,
          depthMode: notes.depthMode,
        })
        .from(notes)
        .innerJoin(studySets, eq(notes.studySetId, studySets.id))
        .where(
          and(
            eq(notes.userId, auth.user.id),
            isNull(notes.deletedAt),
            isNull(studySets.deletedAt),
            or(ilike(notes.title, pattern), ilike(notes.contentMarkdown, pattern))
          )
        )
        .limit(12),
      db
        .select({
          id: documentChunks.id,
          studySetId: documentChunks.studySetId,
          documentId: documentChunks.documentId,
          pageNumber: documentChunks.pageNumber,
          content: documentChunks.content,
        })
        .from(documentChunks)
        .innerJoin(documents, eq(documentChunks.documentId, documents.id))
        .innerJoin(studySets, eq(documentChunks.studySetId, studySets.id))
        .where(
          and(
            eq(documentChunks.userId, auth.user.id),
            isNull(documents.deletedAt),
            isNull(studySets.deletedAt),
            ilike(documentChunks.content, pattern)
          )
        )
        .limit(15),
    ]);

    searchResults = {
      studySets: matchedSets,
      notes: matchedNotes,
      chunks: matchedChunks.map((c) => ({
        id: c.id,
        studySetId: c.studySetId,
        documentId: c.documentId,
        pageNumber: c.pageNumber,
        snippet: c.content.slice(0, 180),
      })),
    };
  }

  return NextResponse.json({
    user: auth.user,
    profile: profileRows[0] ?? null,
    courses: activeCourses,
    folders: activeFolders,
    studySets: activeStudySets,
    favorites: activeStudySets.filter((s) => s.isFavorite),
    trash: {
      courses: trashedCourses,
      studySets: trashedStudySets,
    },
    recentActivities,
    searchResults,
  });
}
