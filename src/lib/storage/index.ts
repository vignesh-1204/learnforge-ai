import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export interface StoragePutResult {
  storageKey: string;
  backend: "vercel-blob" | "local-fs";
  byteSize: number;
}

const LOCAL_STORAGE_ROOT =
  process.env.VERCEL === "1"
    ? path.join(os.tmpdir(), "learnforge-storage")
    : path.resolve(process.cwd(), ".data", "storage");

function sanitizeKeySegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.{2,}/g, "_");
}

export function buildStorageKey(userId: string, scope: string, filename: string): string {
  const safeBase = sanitizeKeySegment(path.basename(filename)).slice(0, 80) || "file.bin";
  return `${sanitizeKeySegment(userId)}/${sanitizeKeySegment(scope)}/${crypto.randomUUID()}-${safeBase}`;
}

export function getStorageMode(): "vercel-blob" | "local-fs" {
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim()) {
    return "vercel-blob";
  }
  if (
    process.env.VERCEL === "1" &&
    process.env.ALLOW_EPHEMERAL_DEMO_STORAGE !== "true"
  ) {
    throw new Error(
      "Object storage not configured: set BLOB_READ_WRITE_TOKEN or ALLOW_EPHEMERAL_DEMO_STORAGE=true"
    );
  }
  return "local-fs";
}

function resolveLocalPath(storageKey: string): string {
  const normalized = storageKey.replace(/^\/+/, "");
  const fullPath = path.resolve(LOCAL_STORAGE_ROOT, normalized);
  if (!fullPath.startsWith(LOCAL_STORAGE_ROOT + path.sep)) {
    throw new Error("Invalid storage key path traversal attempt");
  }
  return fullPath;
}

export async function putObject(
  storageKey: string,
  data: Buffer | Uint8Array,
  contentType: string
): Promise<StoragePutResult> {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const mode = getStorageMode();

  if (mode === "vercel-blob") {
    const { put } = await import("@vercel/blob");
    const result = await put(storageKey, buf, {
      access: "private",
      contentType,
      addRandomSuffix: false,
    });
    return {
      storageKey: result.pathname,
      backend: "vercel-blob",
      byteSize: buf.byteLength,
    };
  }

  const target = resolveLocalPath(storageKey);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buf);
  return {
    storageKey,
    backend: "local-fs",
    byteSize: buf.byteLength,
  };
}

export async function getObjectBuffer(storageKey: string): Promise<Buffer | null> {
  const mode = getStorageMode();

  if (mode === "vercel-blob") {
    const { get } = await import("@vercel/blob");
    const result = await get(storageKey, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const reader = result.stream.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c)));
  }

  const target = resolveLocalPath(storageKey);
  try {
    return await fs.readFile(target);
  } catch {
    return null;
  }
}

export async function deleteObject(storageKey: string): Promise<void> {
  const mode = getStorageMode();
  if (mode === "vercel-blob") {
    const { del } = await import("@vercel/blob");
    await del(storageKey).catch(() => undefined);
    return;
  }
  const target = resolveLocalPath(storageKey);
  await fs.rm(target, { force: true }).catch(() => undefined);
}
