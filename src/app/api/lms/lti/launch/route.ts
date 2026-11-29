import { NextRequest, NextResponse } from "next/server";
import { verifyLtiLaunchToken } from "@/lib/lms/connector";

export async function POST(request: NextRequest) {
  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "Expected LTI 1.3 form POST" }, { status: 400 });
  }
  const idToken = String(formData.get("id_token") ?? "");
  const state = String(formData.get("state") ?? "");
  if (!idToken || !state) {
    return NextResponse.json({ error: "Missing id_token or state" }, { status: 400 });
  }

  try {
    const claims = await verifyLtiLaunchToken({ idToken, state });
    return NextResponse.json({ ok: true, claims });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "LTI 1.3 launch verification failed" },
      { status: 401 }
    );
  }
}
