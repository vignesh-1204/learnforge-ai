import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { flashcardDecks, flashcards } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import {
  exportFlashcardsAnkiTsv,
  exportFlashcardsApkg,
  exportFlashcardsCsv,
} from "@/lib/exports/generators";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const deckId = request.nextUrl.searchParams.get("deckId");
  const format = request.nextUrl.searchParams.get("format") ?? "apkg";
  if (!deckId) return NextResponse.json({ error: "deckId required" }, { status: 400 });

  const db = await getDb();
  const deckRows = await db
    .select()
    .from(flashcardDecks)
    .where(
      and(
        eq(flashcardDecks.id, deckId),
        eq(flashcardDecks.userId, auth.user.id),
        isNull(flashcardDecks.deletedAt)
      )
    )
    .limit(1);

  if (deckRows.length === 0) {
    return NextResponse.json({ error: "Deck not found" }, { status: 404 });
  }
  const deck = deckRows[0];

  const cardRows = await db
    .select()
    .from(flashcards)
    .where(and(eq(flashcards.deckId, deck.id), isNull(flashcards.deletedAt)))
    .orderBy(asc(flashcards.position));

  const safeName = deck.title.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 50) || "deck";

  if (format === "apkg") {
    const buf = await exportFlashcardsApkg(cardRows, deck.title);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeName}.apkg"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (format === "tsv") {
    const tsv = exportFlashcardsAnkiTsv(cardRows, deck.title);
    return new NextResponse(tsv, {
      headers: {
        "Content-Type": "text/tab-separated-values; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeName}-anki.txt"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const csv = exportFlashcardsCsv(cardRows);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}.csv"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
