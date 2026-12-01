import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { studySets } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { createDocumentAndJob, processIngestionStep } from "@/lib/ingestion/pipeline";
import { MAX_UPLOAD_BYTES, validateUploadedFile } from "@/lib/ingestion/validation";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { buildStorageKey, deleteObject, getObjectBuffer, putObject } from "@/lib/storage";

export async function POST(request: NextRequest) {
  try {
    const csrf = verifyCsrfOrigin(request);
    if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

    const auth = await requireApiUser(request);
    if ("response" in auth) return auth.response;

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ error: "Multipart form-data required" }, { status: 400 });
    }

    const studySetId = String(formData.get("studySetId") ?? "");
    const uploadId = String(formData.get("uploadId") ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
    const chunkIndex = Number.parseInt(String(formData.get("chunkIndex") ?? "0"), 10);
    const totalChunks = Number.parseInt(String(formData.get("totalChunks") ?? "1"), 10);
    const filename = String(formData.get("filename") ?? "upload.bin");
    const mimeType = String(formData.get("mimeType") ?? "application/octet-stream");
    const chunkBlob = formData.get("chunk");

    if (!studySetId || !uploadId || !(chunkBlob instanceof Blob)) {
      return NextResponse.json({ error: "Missing studySetId, uploadId, or chunk" }, { status: 400 });
    }
    if (
      !Number.isInteger(chunkIndex) ||
      !Number.isInteger(totalChunks) ||
      chunkIndex < 0 ||
      totalChunks < 1 ||
      totalChunks > 50 ||
      chunkIndex >= totalChunks
    ) {
      return NextResponse.json({ error: "Invalid chunk index bounds" }, { status: 400 });
    }

    const db = await getDb();
    const ownedSet = await db
      .select({ id: studySets.id })
      .from(studySets)
      .where(
        and(
          eq(studySets.id, studySetId),
          eq(studySets.userId, auth.user.id),
          isNull(studySets.deletedAt)
        )
      )
      .limit(1);
    if (ownedSet.length === 0) {
      return NextResponse.json({ error: "Study set not found" }, { status: 404 });
    }

    const chunkBuf = Buffer.from(await chunkBlob.arrayBuffer());
    if (chunkBuf.byteLength > 4 * 1024 * 1024) {
      return NextResponse.json({ error: "Single upload chunk exceeds 4 MB cap" }, { status: 413 });
    }

    const buildChunkKey = (idx: number) =>
      `${auth.user.id}/tmp-chunks/${uploadId}/part-${String(idx).padStart(4, "0")}`;

    if (chunkIndex < totalChunks - 1) {
      // Persist intermediate chunks in object storage so multi-lambda Vercel deployments share state.
      await putObject(buildChunkKey(chunkIndex), chunkBuf, "application/octet-stream");
      return NextResponse.json({
        ok: true,
        completed: false,
        receivedChunk: chunkIndex,
        totalChunks,
      });
    }

    // Final chunk received: fetch prior chunks concurrently, merge in memory, and clean up.
    const priorKeys = Array.from({ length: totalChunks - 1 }, (_, i) => buildChunkKey(i));
    let merged: Buffer;
    try {
      const priorParts = await Promise.all(priorKeys.map((key) => getObjectBuffer(key)));
      let totalBytes = chunkBuf.byteLength;
      const parts: Buffer[] = [];
      for (let i = 0; i < priorParts.length; i++) {
        const part = priorParts[i];
        if (!part) {
          return NextResponse.json(
            { error: `Missing upload chunk ${i + 1}/${totalChunks}; please retry upload` },
            { status: 400 }
          );
        }
        totalBytes += part.byteLength;
        if (totalBytes > MAX_UPLOAD_BYTES) {
          return NextResponse.json({ error: "Assembled file exceeds 100 MB limit" }, { status: 413 });
        }
        parts.push(part);
      }
      parts.push(chunkBuf);
      merged = Buffer.concat(parts);
    } finally {
      await Promise.allSettled(priorKeys.map((key) => deleteObject(key)));
    }

    const validation = validateUploadedFile(filename, mimeType, merged);
    if (!validation.valid || !validation.sourceType || !validation.normalizedMime) {
      return NextResponse.json(
        { error: validation.error ?? "File validation failed" },
        { status: 400 }
      );
    }

    const storageKey = buildStorageKey(auth.user.id, studySetId, filename);
    await putObject(storageKey, merged, validation.normalizedMime);

    const { documentId, jobId } = await createDocumentAndJob({
      userId: auth.user.id,
      studySetId,
      title: path.basename(filename),
      sourceType: validation.sourceType,
      mimeType: validation.normalizedMime,
      storageKey,
      byteSize: merged.byteLength,
    });

    const step = await processIngestionStep(jobId, auth.user.id);
    return NextResponse.json(
      {
        ok: true,
        completed: true,
        documentId,
        jobId,
        ingestion: step,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Chunked upload failed" },
      { status: 500 }
    );
  }
}
