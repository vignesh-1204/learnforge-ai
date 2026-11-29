import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb, getDbStatus } from "@/db";
import { getStorageMode } from "@/lib/storage";

export async function GET() {
  try {
    const db = await getDb();
    await db.execute(sql`SELECT 1`);
    const dbStatus = getDbStatus();
    const storageBackend = getStorageMode();
    const aiProvidersConfigured = {
      openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    };

    return NextResponse.json({
      ok: true,
      db: dbStatus,
      storage: {
        backend: storageBackend,
        isManagedExternal: storageBackend !== "local-fs",
      },
      aiProvidersConfigured,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Health check failed",
      },
      { status: 500 }
    );
  }
}
