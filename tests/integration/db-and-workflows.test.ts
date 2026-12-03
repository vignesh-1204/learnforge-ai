import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { documents, studySets, users } from "@/db/schema";
import { initializeUserAccountRecords } from "@/lib/auth/session";
import { hashPassword } from "@/lib/security/crypto";
import { createDocumentAndJob, processIngestionStep } from "@/lib/ingestion/pipeline";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";

describe("Integration: PGlite Migrations, Ownership Isolation & 505-Page PDF Ingestion", () => {
  it("runs Drizzle migrations, isolates users, and ingests a 505-page PDF via resumable batches", async () => {
    const db = await getDb();

    // Create User A and User B
    const userAId = "user-a-int";
    const userBId = "user-b-int";
    await db.insert(users).values([
      {
        id: userAId,
        email: "alice-int@example.com",
        passwordHash: hashPassword("Password123!"),
        name: "Alice",
        role: "learner",
      },
      {
        id: userBId,
        email: "bob-int@example.com",
        passwordHash: hashPassword("Password123!"),
        name: "Bob",
        role: "learner",
      },
    ]);
    const wsA = await initializeUserAccountRecords(userAId, "Alice");
    await initializeUserAccountRecords(userBId, "Bob");

    const setId = "set-505-pages";
    await db.insert(studySets).values({
      id: setId,
      userId: userAId,
      workspaceId: wsA.workspaceId,
      title: "Massive Textbook",
      subjectTag: "Neurobiology",
    });

    // Build a real 505-page PDF programmatically (proves no 40-page cap!)
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    for (let p = 1; p <= 505; p++) {
      const page = pdfDoc.addPage([400, 400]);
      const text =
        p === 488
          ? "Page 488: Long-term potentiation depends on NMDA receptor calcium influx."
          : `Textbook page ${p}: Synaptic transmission and action potential fundamentals.`;
      page.drawText(text, { x: 24, y: 340, size: 11, font });
    }
    const pdfBytes = Buffer.from(await pdfDoc.save());

    const { documentId, jobId } = await createDocumentAndJob({
      userId: userAId,
      studySetId: setId,
      title: "neurobiology-textbook.pdf",
      sourceType: "pdf",
      mimeType: "application/pdf",
      storageKey: "test/neurobiology-textbook.pdf",
      byteSize: pdfBytes.byteLength,
    });

    const { putObject } = await import("@/lib/storage");
    await putObject("test/neurobiology-textbook.pdf", pdfBytes, "application/pdf");

    // Advance resumable 25-page batches until complete (505 / 25 => 21 steps)
    let status = "processing";
    let iterations = 0;
    let lastProgress = 0;
    while (status !== "completed" && iterations < 30) {
      const step = await processIngestionStep(jobId, userAId);
      status = step.status;
      lastProgress = step.progressPct;
      iterations++;
    }

    expect(status).toBe("completed");
    expect(lastProgress).toBe(100);
    expect(iterations).toBeGreaterThan(10);

    const [docRow] = await db.select().from(documents).where(eq(documents.id, documentId));
    expect(docRow.pageCount).toBe(505);

    // Citation-locked retrieval locates page 488 for User A
    const hitsA = await retrieveGroundedChunks({
      userId: userAId,
      studySetId: setId,
      query: "NMDA receptor calcium influx long-term potentiation",
      topK: 3,
    });
    expect(hitsA.length).toBeGreaterThan(0);
    expect(hitsA[0].citation.pageNumber).toBe(488);

    // Ownership isolation: User B gets zero results for User A's study set
    const hitsB = await retrieveGroundedChunks({
      userId: userBId,
      studySetId: setId,
      query: "NMDA receptor",
      topK: 3,
    });
    expect(hitsB).toHaveLength(0);
  }, 60_000);
});
