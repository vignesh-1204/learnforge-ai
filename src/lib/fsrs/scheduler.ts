import { DefaultScheduler, Rating, type Grade } from "ts-fsrs";
import type { fsrsStates } from "@/db/schema";

export type FsrsRatingValue = 1 | 2 | 3 | 4;

type FsrsSchedulerInstance = Awaited<ReturnType<typeof DefaultScheduler<"FSRS-6">>>;

let schedulerPromise: Promise<FsrsSchedulerInstance> | null = null;

async function getScheduler(): Promise<FsrsSchedulerInstance> {
  if (!schedulerPromise) {
    schedulerPromise = DefaultScheduler({
      version: "FSRS-6",
      enableFuzz: false,
    });
  }
  return schedulerPromise;
}

export interface PersistedFsrsSnapshot {
  cardId: string;
  due: Date;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  learningSteps: number;
  state: number;
  lastReview: Date | null;
}

export function createInitialFsrsState(cardId: string, now = new Date()): PersistedFsrsSnapshot {
  return {
    cardId,
    due: now,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    learningSteps: 0,
    state: 0,
    lastReview: null,
  };
}

function toScheduleStatus(state: number): "new" | "learning" | "review" | "relearning" {
  switch (state) {
    case 1:
      return "learning";
    case 2:
      return "review";
    case 3:
      return "relearning";
    default:
      return "new";
  }
}

function toSchedulerCardInput(row: PersistedFsrsSnapshot) {
  return {
    cardId: row.cardId,
    stability: row.stability,
    difficulty: row.difficulty,
    dueAt: row.due,
    lastReviewAt: row.lastReview,
    reps: row.reps,
    lapses: row.lapses,
    scheduledDays: row.scheduledDays,
    learningStep: row.learningSteps,
    state: row.state,
    scheduleStatus: toScheduleStatus(row.state),
  };
}

export function mapRatingToGrade(rating: FsrsRatingValue): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

export async function previewFsrsOutcomes(
  snapshot: PersistedFsrsSnapshot,
  now = new Date()
): Promise<
  Array<{
    rating: FsrsRatingValue;
    label: "Again" | "Hard" | "Good" | "Easy";
    nextDue: Date;
    scheduledDays: number;
    stability: number;
    difficulty: number;
  }>
> {
  const scheduler = await getScheduler();
  const card = snapshot.reps === 0 ? scheduler.newCard({ now }) : toSchedulerCardInput(snapshot);
  const items = Array.from(
    scheduler.preview({
      card: card as Parameters<FsrsSchedulerInstance["preview"]>[0]["card"],
      now,
    })
  );

  const labelMap: Record<number, "Again" | "Hard" | "Good" | "Easy"> = {
    1: "Again",
    2: "Hard",
    3: "Good",
    4: "Easy",
  };

  return items.map((item) => ({
    rating: item.grade as FsrsRatingValue,
    label: labelMap[item.grade] ?? "Good",
    nextDue: item.card.dueAt,
    scheduledDays: item.card.scheduledDays,
    stability: item.card.stability,
    difficulty: item.card.difficulty,
  }));
}

export async function applyFsrsReview(
  snapshot: PersistedFsrsSnapshot,
  rating: FsrsRatingValue,
  now = new Date()
): Promise<{
  next: PersistedFsrsSnapshot;
  scheduledDays: number;
  stabilityAfter: number;
  difficultyAfter: number;
}> {
  const scheduler = await getScheduler();
  const grade = mapRatingToGrade(rating);
  const cardInput =
    snapshot.reps === 0 ? scheduler.newCard({ now }) : toSchedulerCardInput(snapshot);

  const result = scheduler.review({
    card: cardInput as Parameters<FsrsSchedulerInstance["review"]>[0]["card"],
    now,
    grade,
  });

  const updated = result.card;
  const elapsedDays = snapshot.lastReview
    ? Math.max(0, Math.floor((now.getTime() - snapshot.lastReview.getTime()) / 86_400_000))
    : 0;

  return {
    next: {
      cardId: snapshot.cardId,
      due: updated.dueAt,
      stability: updated.stability,
      difficulty: updated.difficulty,
      elapsedDays,
      scheduledDays: updated.scheduledDays,
      reps: updated.reps,
      lapses: updated.lapses,
      learningSteps: updated.learningStep,
      state: updated.state,
      lastReview: updated.lastReviewAt ?? now,
    },
    scheduledDays: updated.scheduledDays,
    stabilityAfter: updated.stability,
    difficultyAfter: updated.difficulty,
  };
}

export function computeCardRetrievability(
  row: Pick<typeof fsrsStates.$inferSelect, "reps" | "stability" | "lastReview">,
  now = new Date()
): number {
  if (row.reps === 0 || !row.lastReview) return 0;
  const elapsedDays = Math.max(0, (now.getTime() - row.lastReview.getTime()) / 86_400_000);
  const s = Math.max(0.1, row.stability);
  const r = Math.pow(1 + (19 / 81) * (elapsedDays / s), -0.5);
  return Math.min(1, Math.max(0, r));
}
