import { describe, expect, it } from "vitest";
import {
  applyFsrsReview,
  computeCardRetrievability,
  createInitialFsrsState,
  previewFsrsOutcomes,
} from "@/lib/fsrs/scheduler";

describe("FSRS Spaced Repetition Scheduler (ts-fsrs)", () => {
  it("computes increasing intervals from Again -> Hard -> Good -> Easy", async () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const initial = createInitialFsrsState("card-1", now);

    const previews = await previewFsrsOutcomes(initial, now);
    expect(previews).toHaveLength(4);
    expect(previews.map((p) => p.label)).toEqual(["Again", "Hard", "Good", "Easy"]);

    const againRes = await applyFsrsReview(initial, 1, now);
    const easyRes = await applyFsrsReview(initial, 4, now);

    expect(easyRes.next.due.getTime()).toBeGreaterThan(againRes.next.due.getTime());
    expect(easyRes.stabilityAfter).toBeGreaterThan(againRes.stabilityAfter);
    expect(easyRes.next.reps).toBe(1);
    expect(easyRes.next.lastReview?.toISOString()).toBe(now.toISOString());
  });

  it("tracks multi-step review progression and retrievability decay", async () => {
    const day0 = new Date("2026-06-01T10:00:00Z");
    const s0 = createInitialFsrsState("card-2", day0);
    const r1 = await applyFsrsReview(s0, 3, day0);

    const day3 = new Date("2026-06-04T10:00:00Z");
    const r2 = await applyFsrsReview(r1.next, 3, day3);

    expect(r2.next.reps).toBe(2);
    expect(r2.next.stability).toBeGreaterThan(r1.next.stability);

    const rNow = computeCardRetrievability(r2.next, day3);
    const rLater = computeCardRetrievability(
      r2.next,
      new Date(day3.getTime() + 14 * 86_400_000)
    );
    expect(rNow).toBeGreaterThan(0.9);
    expect(rLater).toBeLessThan(rNow);
  });
});
