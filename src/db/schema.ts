import {
  AnyPgColumn,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export interface CitationRef {
  citationId: string;
  documentId: string;
  documentTitle: string;
  chunkId: string;
  pageNumber: number;
  startSec?: number | null;
  endSec?: number | null;
  excerpt: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcclusionMask {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface RubricCriterion {
  id: string;
  name: string;
  weight: number;
  maxPoints: number;
  levels: Array<{
    label: string;
    points: number;
    description: string;
  }>;
}

export interface NoteHighlight {
  id: string;
  quote: string;
  note?: string;
  color: "indigo" | "emerald" | "amber";
  createdAt: string;
}

export interface EncryptedSecretBlob {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
  hint: string;
}

// 1. Users
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("learner"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 2. Profiles
export const profiles = pgTable("profiles", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  bio: text("bio").notNull().default(""),
  studyGoal: text("study_goal").notNull().default("Master active coursework"),
  dailyTargetMinutes: integer("daily_target_minutes").notNull().default(45),
  xp: integer("xp").notNull().default(0),
  streakDays: integer("streak_days").notNull().default(0),
  lastActiveDate: text("last_active_date"),
  avatarUrl: text("avatar_url"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 3. Sessions
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)]
);

// 4. Password Reset Tokens
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// 5. Workspaces
export const workspaces = pgTable("workspaces", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 6. Courses
export const courses = pgTable(
  "courses",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    code: text("code").notNull().default(""),
    term: text("term").notNull().default(""),
    colorToken: text("color_token").notNull().default("indigo"),
    isFavorite: boolean("is_favorite").notNull().default(false),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("courses_user_idx").on(t.userId)]
);

// 7. Folders
export const folders = pgTable(
  "folders",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id").references(() => courses.id, { onDelete: "cascade" }),
    parentFolderId: text("parent_folder_id").references((): AnyPgColumn => folders.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("folders_user_idx").on(t.userId)]
);

// 8. Study Sets
export const studySets = pgTable(
  "study_sets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    courseId: text("course_id").references(() => courses.id, { onDelete: "set null" }),
    folderId: text("folder_id").references(() => folders.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    subjectTag: text("subject_tag").notNull().default("General"),
    isFavorite: boolean("is_favorite").notNull().default(false),
    version: integer("version").notNull().default(1),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("study_sets_user_idx").on(t.userId)]
);

// 9. Documents
export const documents = pgTable(
  "documents",
  {
    id: text("id").primaryKey(),
    studySetId: text("study_set_id")
      .notNull()
      .references(() => studySets.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sourceType: text("source_type").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull().default(0),
    storageKey: text("storage_key").notNull(),
    sourceUrl: text("source_url"),
    pageCount: integer("page_count").notNull().default(0),
    durationSec: real("duration_sec"),
    status: text("status").notNull().default("queued"),
    errorMessage: text("error_message"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_study_set_idx").on(t.studySetId)]
);

// 10. Document Pages
export const documentPages = pgTable(
  "document_pages",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(),
    label: text("label").notNull(),
    textContent: text("text_content").notNull(),
    ocrUsed: boolean("ocr_used").notNull().default(false),
    startSec: real("start_sec"),
    endSec: real("end_sec"),
    wordCount: integer("word_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("document_pages_doc_page_uidx").on(t.documentId, t.pageNumber)]
);

// 11. Extracted Figures
export const extractedFigures = pgTable(
  "extracted_figures",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(),
    figureIndex: integer("figure_index").notNull(),
    caption: text("caption").notNull().default(""),
    ocrDescription: text("ocr_description").notNull().default(""),
    bboxJson: jsonb("bbox_json").$type<BoundingBox>().notNull(),
    storageKey: text("storage_key"),
    mimeType: text("mime_type").notNull().default("image/png"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("extracted_figures_doc_idx").on(t.documentId)]
);

// 12. Ingestion Jobs
export const ingestionJobs = pgTable(
  "ingestion_jobs",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    stage: text("stage").notNull().default("upload"),
    cursorPage: integer("cursor_page").notNull().default(0),
    batchSize: integer("batch_size").notNull().default(25),
    totalPages: integer("total_pages").notNull().default(0),
    processedPages: integer("processed_pages").notNull().default(0),
    progressPct: integer("progress_pct").notNull().default(0),
    errorDetail: text("error_detail"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ingestion_jobs_doc_idx").on(t.documentId)]
);

// 13. Document Chunks
export const documentChunks = pgTable(
  "document_chunks",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id")
      .notNull()
      .references(() => studySets.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    headingPath: text("heading_path").notNull().default(""),
    content: text("content").notNull(),
    tokenCount: integer("token_count").notNull().default(0),
    startSec: real("start_sec"),
    endSec: real("end_sec"),
    bboxJson: jsonb("bbox_json").$type<BoundingBox | null>(),
    bm25TermsJson: jsonb("bm25_terms_json").$type<Record<string, number>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("document_chunks_set_doc_page_idx").on(t.studySetId, t.documentId, t.pageNumber)]
);

// 14. Embeddings (Cross-driver compatible variable-dimension number array)
export const embeddings = pgTable(
  "embeddings",
  {
    id: text("id").primaryKey(),
    chunkId: text("chunk_id")
      .notNull()
      .references(() => documentChunks.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id")
      .notNull()
      .references(() => studySets.id, { onDelete: "cascade" }),
    modelName: text("model_name").notNull(),
    dimensions: integer("dimensions").notNull(),
    vector: doublePrecision("vector").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("embeddings_chunk_model_uidx").on(t.chunkId, t.modelName),
    index("embeddings_study_set_idx").on(t.studySetId),
  ]
);

// 15. Notes
export const notes = pgTable(
  "notes",
  {
    id: text("id").primaryKey(),
    studySetId: text("study_set_id")
      .notNull()
      .references(() => studySets.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    depthMode: text("depth_mode").notNull().default("standard"),
    contentMarkdown: text("content_markdown").notNull(),
    citationsJson: jsonb("citations_json").$type<CitationRef[]>().notNull().default([]),
    highlightsJson: jsonb("highlights_json").$type<NoteHighlight[]>().notNull().default([]),
    providerLabel: text("provider_label").notNull().default("demo"),
    isDemo: boolean("is_demo").notNull().default(false),
    version: integer("version").notNull().default(1),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notes_study_set_idx").on(t.studySetId)]
);

// 16. Tutor Sessions
export const tutorSessions = pgTable(
  "tutor_sessions",
  {
    id: text("id").primaryKey(),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    mode: text("mode").notNull().default("socratic"),
    sessionKind: text("session_kind").notNull().default("nova"),
    lessonStateJson: jsonb("lesson_state_json").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tutor_sessions_user_idx").on(t.userId)]
);

// 17. Tutor Messages
export const tutorMessages = pgTable(
  "tutor_messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => tutorSessions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    parentMessageId: text("parent_message_id").references((): AnyPgColumn => tutorMessages.id, {
      onDelete: "set null",
    }),
    branchId: text("branch_id").notNull().default("main"),
    role: text("role").notNull(),
    content: text("content").notNull(),
    citationsJson: jsonb("citations_json").$type<CitationRef[]>().notNull().default([]),
    isPinned: boolean("is_pinned").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tutor_messages_session_idx").on(t.sessionId)]
);

// 18. Flashcard Decks
export const flashcardDecks = pgTable(
  "flashcard_decks",
  {
    id: text("id").primaryKey(),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("flashcard_decks_user_idx").on(t.userId)]
);

// 19. Flashcards
export const flashcards = pgTable(
  "flashcards",
  {
    id: text("id").primaryKey(),
    deckId: text("deck_id")
      .notNull()
      .references(() => flashcardDecks.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardType: text("card_type").notNull().default("basic"),
    front: text("front").notNull(),
    back: text("back").notNull(),
    clozeText: text("cloze_text"),
    occlusionJson: jsonb("occlusion_json").$type<{
      imageUrl: string;
      figureId?: string;
      masks: OcclusionMask[];
    } | null>(),
    sourceCitationJson: jsonb("source_citation_json").$type<CitationRef | null>(),
    position: integer("position").notNull().default(0),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("flashcards_deck_idx").on(t.deckId)]
);

// 20. FSRS States
export const fsrsStates = pgTable(
  "fsrs_states",
  {
    id: text("id").primaryKey(),
    cardId: text("card_id")
      .notNull()
      .unique()
      .references(() => flashcards.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    due: timestamp("due", { withTimezone: true }).notNull().defaultNow(),
    stability: real("stability").notNull().default(0),
    difficulty: real("difficulty").notNull().default(0),
    elapsedDays: integer("elapsed_days").notNull().default(0),
    scheduledDays: integer("scheduled_days").notNull().default(0),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    learningSteps: integer("learning_steps").notNull().default(0),
    state: integer("state").notNull().default(0),
    lastReview: timestamp("last_review", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("fsrs_states_user_due_idx").on(t.userId, t.due)]
);

// 21. Review Events
export const reviewEvents = pgTable(
  "review_events",
  {
    id: text("id").primaryKey(),
    cardId: text("card_id")
      .notNull()
      .references(() => flashcards.id, { onDelete: "cascade" }),
    deckId: text("deck_id")
      .notNull()
      .references(() => flashcardDecks.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    durationMs: integer("duration_ms").notNull().default(0),
    scheduledDays: integer("scheduled_days").notNull().default(0),
    stabilityAfter: real("stability_after").notNull().default(0),
    difficultyAfter: real("difficulty_after").notNull().default(0),
    clientEventId: text("client_event_id").unique(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("review_events_user_date_idx").on(t.userId, t.reviewedAt)]
);

// 22. Quizzes
export const quizzes = pgTable(
  "quizzes",
  {
    id: text("id").primaryKey(),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    mode: text("mode").notNull().default("practice"),
    timeLimitSec: integer("time_limit_sec"),
    sectionsJson: jsonb("sections_json")
      .$type<Array<{ id: string; title: string; timeLimitSec?: number }>>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("quizzes_user_idx").on(t.userId)]
);

// 23. Questions
export const questions = pgTable(
  "questions",
  {
    id: text("id").primaryKey(),
    quizId: text("quiz_id")
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questionType: text("question_type").notNull().default("mcq"),
    sectionTitle: text("section_title").notNull().default("Section 1"),
    topic: text("topic").notNull().default("General"),
    difficulty: integer("difficulty").notNull().default(2),
    prompt: text("prompt").notNull(),
    optionsJson: jsonb("options_json").$type<string[]>().notNull().default([]),
    correctAnswer: text("correct_answer").notNull(),
    explanation: text("explanation").notNull().default(""),
    citationsJson: jsonb("citations_json").$type<CitationRef[]>().notNull().default([]),
    verificationStatus: text("verification_status").notNull().default("ai_generated"),
    moderatorNote: text("moderator_note"),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("questions_quiz_idx").on(t.quizId)]
);

// 24. Exam Attempts
export const examAttempts = pgTable(
  "exam_attempts",
  {
    id: text("id").primaryKey(),
    quizId: text("quiz_id")
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    answersJson: jsonb("answers_json").$type<Record<string, string>>().notNull().default({}),
    flaggedIdsJson: jsonb("flagged_ids_json").$type<string[]>().notNull().default([]),
    scorePct: real("score_pct").notNull().default(0),
    correctCount: integer("correct_count").notNull().default(0),
    totalCount: integer("total_count").notNull().default(0),
    durationSec: integer("duration_sec").notNull().default(0),
    weakTopicsJson: jsonb("weak_topics_json").$type<string[]>().notNull().default([]),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("exam_attempts_user_idx").on(t.userId)]
);

// 25. Rubrics
export const rubrics = pgTable(
  "rubrics",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    criteriaJson: jsonb("criteria_json").$type<RubricCriterion[]>().notNull().default([]),
    totalPoints: integer("total_points").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rubrics_user_idx").on(t.userId)]
);

// 26. Assignments
export const assignments = pgTable(
  "assignments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    rubricId: text("rubric_id")
      .notNull()
      .references(() => rubrics.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    submissionType: text("submission_type").notNull().default("essay"),
    versionNumber: integer("version_number").notNull().default(1),
    parentAssignmentId: text("parent_assignment_id").references((): AnyPgColumn => assignments.id, {
      onDelete: "set null",
    }),
    submissionText: text("submission_text").notNull(),
    evaluationJson: jsonb("evaluation_json").$type<Record<string, unknown>>().notNull().default({}),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assignments_user_idx").on(t.userId)]
);

// 27. Roleplay Sessions
export const roleplaySessions = pgTable(
  "roleplay_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    scenarioType: text("scenario_type").notNull(),
    characterName: text("character_name").notNull(),
    characterRole: text("character_role").notNull(),
    difficulty: text("difficulty").notNull().default("intermediate"),
    transcriptJson: jsonb("transcript_json")
      .$type<Array<{ role: "user" | "character"; content: string; timestamp: string }>>()
      .notNull()
      .default([]),
    feedbackJson: jsonb("feedback_json").$type<Record<string, unknown> | null>(),
    score: integer("score"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("roleplay_sessions_user_idx").on(t.userId)]
);

// 28. Learning Activities (also backs Arcade scores, XP, streaks, activity log)
export const learningActivities = pgTable(
  "learning_activities",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    activityType: text("activity_type").notNull(),
    score: integer("score").notNull().default(0),
    maxScore: integer("max_score").notNull().default(100),
    xpEarned: integer("xp_earned").notNull().default(0),
    durationSec: integer("duration_sec").notNull().default(0),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("learning_activities_user_idx").on(t.userId)]
);

// 29. Study Plans
export const studyPlans = pgTable(
  "study_plans",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    examDate: timestamp("exam_date", { withTimezone: true }),
    syllabusJson: jsonb("syllabus_json")
      .$type<Array<{ id: string; topic: string; targetDate: string; completed: boolean }>>()
      .notNull()
      .default([]),
    dailyMinutes: integer("daily_minutes").notNull().default(45),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("study_plans_user_idx").on(t.userId)]
);

// 30. Calendar Events
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: text("id").primaryKey(),
    studyPlanId: text("study_plan_id")
      .notNull()
      .references(() => studyPlans.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    eventType: text("event_type").notNull().default("study_block"),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    topic: text("topic").notNull().default(""),
    completed: boolean("completed").notNull().default(false),
    priority: text("priority").notNull().default("medium"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("calendar_events_user_idx").on(t.userId)]
);

// 31. Achievements
export const achievements = pgTable(
  "achievements",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    badgeKey: text("badge_key").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("achievements_user_badge_uidx").on(t.userId, t.badgeKey)]
);

// 32. Mini-Apps
export const miniApps = pgTable(
  "mini_apps",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id").references(() => studySets.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    prompt: text("prompt").notNull(),
    htmlCode: text("html_code").notNull(),
    shareSlug: text("share_slug").notNull().unique(),
    isPublic: boolean("is_public").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("mini_apps_user_idx").on(t.userId)]
);

// 33. Audio Recaps
export const audioRecaps = pgTable(
  "audio_recaps",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id")
      .notNull()
      .references(() => studySets.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    format: text("format").notNull().default("two_host"),
    durationTargetMin: integer("duration_target_min").notNull().default(10),
    tone: text("tone").notNull().default("deep_intuition"),
    selectedChaptersJson: jsonb("selected_chapters_json").$type<string[]>().notNull().default([]),
    scriptJson: jsonb("script_json")
      .$type<
        Array<{
          speaker: string;
          text: string;
          startSec: number;
          endSec: number;
          chapter: string;
        }>
      >()
      .notNull()
      .default([]),
    markersJson: jsonb("markers_json")
      .$type<Array<{ label: string; timeSec: number }>>()
      .notNull()
      .default([]),
    audioStorageKey: text("audio_storage_key"),
    audioMimeType: text("audio_mime_type").notNull().default("audio/wav"),
    resumeOffsetSec: real("resume_offset_sec").notNull().default(0),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audio_recaps_user_idx").on(t.userId)]
);

// 34. Visual Explainers
export const visualExplainers = pgTable(
  "visual_explainers",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id")
      .notNull()
      .references(() => studySets.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    topic: text("topic").notNull(),
    scenesJson: jsonb("scenes_json")
      .$type<
        Array<{
          id: string;
          title: string;
          durationSec: number;
          caption: string;
          narration: string;
          elements: Array<{
            id: string;
            kind: "node" | "arrow" | "formula" | "callout";
            x: number;
            y: number;
            w?: number;
            h?: number;
            x2?: number;
            y2?: number;
            label: string;
            accent?: string;
          }>;
        }>
      >()
      .notNull()
      .default([]),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("visual_explainers_user_idx").on(t.userId)]
);

// 35. Knowledge Concepts
export const knowledgeConcepts = pgTable(
  "knowledge_concepts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studySetId: text("study_set_id")
      .notNull()
      .references(() => studySets.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    summary: text("summary").notNull().default(""),
    masteryPct: real("mastery_pct").notNull().default(0),
    isWeak: boolean("is_weak").notNull().default(false),
    dependsOnJson: jsonb("depends_on_json").$type<string[]>().notNull().default([]),
    sourceCitationsJson: jsonb("source_citations_json").$type<CitationRef[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("knowledge_concepts_set_idx").on(t.studySetId)]
);

// 36. User Settings (Encrypted BYOK + Model Router)
export const userSettings = pgTable("user_settings", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  theme: text("theme").notNull().default("system"),
  fastModel: text("fast_model").notNull().default("gpt-4o-mini"),
  reasoningModel: text("reasoning_model").notNull().default("gpt-4o"),
  embeddingModel: text("embedding_model").notNull().default("text-embedding-3-small"),
  voiceProvider: text("voice_provider").notNull().default("openai"),
  preferredProvider: text("preferred_provider").notNull().default("auto"),
  localModelUrl: text("local_model_url").notNull().default(""),
  encryptedKeysJson: jsonb("encrypted_keys_json")
    .$type<Record<string, EncryptedSecretBlob>>()
    .notNull()
    .default({}),
  lmsConfigJson: jsonb("lms_config_json").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 37. LTI 1.3 Nonces
export const ltiNonces = pgTable("lti_nonces", {
  id: text("id").primaryKey(),
  nonce: text("nonce").notNull().unique(),
  state: text("state").notNull(),
  issuer: text("issuer").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
