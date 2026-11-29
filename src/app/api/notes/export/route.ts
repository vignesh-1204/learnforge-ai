import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { notes, studySets } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import {
  exportNoteMarkdown,
  exportObsidianMarkdown,
  exportTextDocumentPdf,
} from "@/lib/exports/generators";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const noteId = request.nextUrl.searchParams.get("noteId");
  const format = request.nextUrl.searchParams.get("format") ?? "md";
  if (!noteId) return NextResponse.json({ error: "noteId required" }, { status: 400 });

  const db = await getDb();
  const rows = await db
    .select({
      note: notes,
      studySetTitle: studySets.title,
      subjectTag: studySets.subjectTag,
    })
    .from(notes)
    .innerJoin(studySets, eq(notes.studySetId, studySets.id))
    .where(and(eq(notes.id, noteId), eq(notes.userId, auth.user.id), isNull(notes.deletedAt)))
    .limit(1);

  if (rows.length === 0) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  const { note, studySetTitle, subjectTag } = rows[0];
  const safeBase = note.title.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 60) || "notes";

  if (format === "pdf") {
    const pdfBuf = await exportTextDocumentPdf(
      note.title,
      `Study Set: ${studySetTitle} | Depth: ${note.depthMode}`,
      exportNoteMarkdown({
        title: note.title,
        depthMode: note.depthMode,
        contentMarkdown: note.contentMarkdown,
        citations: note.citationsJson ?? [],
        studySetTitle,
        subjectTag,
      })
    );
    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeBase}.pdf"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const text =
    format === "obsidian"
      ? exportObsidianMarkdown({
          title: note.title,
          depthMode: note.depthMode,
          contentMarkdown: note.contentMarkdown,
          citations: note.citationsJson ?? [],
          studySetTitle,
          subjectTag,
        })
      : exportNoteMarkdown({
          title: note.title,
          depthMode: note.depthMode,
          contentMarkdown: note.contentMarkdown,
          citations: note.citationsJson ?? [],
          studySetTitle,
          subjectTag,
        });

  return new NextResponse(text, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeBase}${format === "obsidian" ? "-obsidian" : ""}.md"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
