import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { computeReadinessScore } from "@/lib/planner/readiness";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";

describe("Domain logic: Readiness formula, CSRF guard & Rate Limiter", () => {
  it("computes transparent weighted Exam Readiness strictly within [0, 100]", () => {
    const score = computeReadinessScore({
      avgFsrsRetrievabilityPct: 80,
      recentQuizAccuracyPct: 90,
      syllabusCompletionPct: 50,
      topicMasteryPct: 70,
    });
    // 0.4*80 + 0.3*90 + 0.15*50 + 0.15*70 = 32 + 27 + 7.5 + 10.5 = 77
    expect(score).toBe(77);

    expect(
      computeReadinessScore({
        avgFsrsRetrievabilityPct: 0,
        recentQuizAccuracyPct: 0,
        syllabusCompletionPct: 0,
        topicMasteryPct: 0,
      })
    ).toBe(0);
  });

  it("blocks cross-origin POST requests while allowing matching origin or LTI launch exemption", () => {
    const evilReq = new NextRequest("https://learnforge.example/api/notes", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        host: "learnforge.example",
      },
    });
    expect(verifyCsrfOrigin(evilReq).ok).toBe(false);

    const sameOriginReq = new NextRequest("https://learnforge.example/api/notes", {
      method: "POST",
      headers: {
        origin: "https://learnforge.example",
        host: "learnforge.example",
      },
    });
    expect(verifyCsrfOrigin(sameOriginReq).ok).toBe(true);

    const ltiReq = new NextRequest("https://learnforge.example/api/lms/lti/launch", {
      method: "POST",
      headers: {
        origin: "https://canvas.university.edu",
        host: "learnforge.example",
      },
    });
    expect(verifyCsrfOrigin(ltiReq).ok).toBe(true);
  });

  it("enforces sliding-window rate limits per key", () => {
    const key = `unit-rate-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(false);
  });
});
