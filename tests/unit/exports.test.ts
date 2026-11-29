import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  exportFlashcardsAnkiTsv,
  exportFlashcardsApkg,
  exportFlashcardsCsv,
  exportNoteMarkdown,
  exportObsidianMarkdown,
  exportTextDocumentPdf,
} from "@/lib/exports/generators";

describe("Universal Export Generators", () => {
  const sampleCards = [
    {
      id: "c1",
      front: "What is FSRS?",
      back: "Free Spaced Repetition Scheduler based on DSR memory model.",
      cardType: "basic",
    },
    {
      id: "c2",
      front: "Cloze item",
      back: "ATP",
      cardType: "cloze",
      clozeText: "Mitochondria synthesize {{c1::ATP}}.",
    },
  ];

  it("exports CSV and Anki TSV cleanly", () => {
    const csv = exportFlashcardsCsv(sampleCards);
    expect(csv).toContain("Front,Back,Type,Tags");
    expect(csv).toContain("{{c1::ATP}}");

    const tsv = exportFlashcardsAnkiTsv(sampleCards, "Biology 101");
    expect(tsv).toContain("#separator:tab");
    expect(tsv).toContain("#deck:Biology 101");
  });

  it("generates a real Anki .apkg archive with collection.anki2 SQLite DB", async () => {
    const apkgBuf = await exportFlashcardsApkg(sampleCards, "Neuroscience");
    const zip = await JSZip.loadAsync(apkgBuf);
    expect(zip.file("collection.anki2")).not.toBeNull();
    expect(zip.file("media")).not.toBeNull();
    const sqliteHeader = (await zip.file("collection.anki2")!.async("nodebuffer"))
      .subarray(0, 15)
      .toString("ascii");
    expect(sqliteHeader).toBe("SQLite format 3");
  });

  it("exports Markdown, Obsidian Markdown, and valid PDF bytes", async () => {
    const note = {
      title: "Cellular Respiration",
      depthMode: "standard",
      contentMarkdown: "## Overview\nGlycolysis produces pyruvate.",
      citations: [
        {
          citationId: "cit-1",
          documentId: "d1",
          documentTitle: "Bio.pdf",
          chunkId: "ck1",
          pageNumber: 7,
          excerpt: "Glycolysis takes place in the cytosol.",
        },
      ],
      studySetTitle: "BIO 101",
      subjectTag: "Biology",
    };

    const md = exportNoteMarkdown(note);
    expect(md).toContain("## Verified Sources");

    const obs = exportObsidianMarkdown(note);
    expect(obs).toContain('study_set: "[[BIO 101]]"');
    expect(obs).toContain("[[Bio.pdf#Page 7]]");

    const pdfBuf = await exportTextDocumentPdf(note.title, "BIO 101", note.contentMarkdown);
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
