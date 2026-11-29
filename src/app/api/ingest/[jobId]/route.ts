import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ingestionJobs } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { processIngestionStep } from "@/lib/ingestion/pipeline";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const { jobId } = await context.params;
  const db = await getDb();
  const rows = await db
    .select()
    .from(ingestionJobs)
    .where(and(eq(ingestionJobs.id, jobId), eq(ingestionJobs.userId, auth.user.id)))
    .limit(1);

  if (rows.length === 0) {
    return NextResponse.json({ error: "Ingestion job not found" }, { status: 404 });
  }
  return NextResponse.json({ job: rows[0] });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const { jobId } = await context.params;
  try {
    const result = await processIngestionStep(jobId, auth.user.id);
    return NextResponse.json({ ingestion: result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ingestion step failed" },
      { status: 404 }
    );
  }
}
