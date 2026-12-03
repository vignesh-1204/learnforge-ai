"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  GitBranch,
  Highlighter,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  Network,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
  Video,
  Volume2,
  Globe,
} from "lucide-react";
import type { CitationRef, NoteHighlight } from "@/db/schema";
import { SafeMarkdown } from "@/components/ui/SafeMarkdown";
import {
  KnowledgeGraphView,
  type ConceptNodeRecord,
} from "@/components/studio/KnowledgeGraphView";
import { saveOfflineNotes, getOfflineNotes } from "@/lib/offline/indexeddb";
import { fetchJson, parseJsonResponse } from "@/lib/http/safe-json";

interface StudySetDetailResponse {
  studySet: {
    id: string;
    title: string;
    description: string;
    subjectTag: string;
    isFavorite: boolean;
  };
  documents: Array<{
    id: string;
    title: string;
    sourceType: string;
    mimeType: string;
    byteSize: number;
    pageCount: number;
    status: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
  ingestionJobs: Array<{
    id: string;
    documentId: string;
    status: string;
    totalPages: number;
    processedPages: number;
    chunkSize: number;
    errorMessage: string | null;
  }>;
  figures: Array<{
    id: string;
    documentId: string;
    pageNumber: number;
    caption: string;
    figureType: string;
    mimeType: string;
    boundingBoxJson: { x: number; y: number; width: number; height: number } | null;
  }>;
  pagesPreview: Array<{
    id: string;
    documentId: string;
    pageNumber: number;
    label: string;
    textContent: string;
    ocrUsed: boolean;
    startSec: number | null;
    endSec: number | null;
  }>;
  notes: Array<{
    id: string;
    title: string;
    depthMode: string;
    contentMarkdown: string;
    citationsJson: CitationRef[];
    highlightsJson: NoteHighlight[];
    isDemo: boolean;
    version: number;
    updatedAt: string;
  }>;
  decks: Array<{ id: string; title: string }>;
  quizzes: Array<{ id: string; title: string; mode: string }>;
  tutorSessions: Array<{
    id: string;
    title: string;
    mode: string;
    sessionKind: string;
    lessonStateJson: unknown;
  }>;
  concepts: ConceptNodeRecord[];
}

interface TutorMessageRecord {
  id: string;
  role: string;
  content: string;
  citationsJson: CitationRef[];
  isPinned: boolean;
  branchId: string;
  isDemo: boolean;
  createdAt: string;
}

interface TutorMeSlide {
  id: string;
  title: string;
  narration: string;
  keyTakeaway: string;
  whiteboardBlocks: Array<{
    kind: "heading" | "formula" | "diagram_step" | "callout";
    text: string;
  }>;
  citationIds: string[];
}

type StudioTab = "sources" | "notes" | "tutor" | "tutor-me" | "graph";

export function StudySetStudioClient({ studySetId }: { studySetId: string }) {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<StudioTab>("sources");
  const [showInspector, setShowInspector] = useState(true);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Split Source Inspector state
  const [inspectedDocId, setInspectedDocId] = useState<string | null>(null);
  const [inspectedPage, setInspectedPage] = useState<number>(1);
  const [activeCitationHighlight, setActiveCitationHighlight] = useState<CitationRef | null>(null);

  // Ingestion controls
  const [uploading, setUploading] = useState(false);
  const [uploadProgressLabel, setUploadProgressLabel] = useState("");
  const [ingestMode, setIngestMode] = useState<"web" | "youtube" | "text">("web");
  const [ingestUrl, setIngestUrl] = useState("");
  const [ingestTitle, setIngestTitle] = useState("");
  const [ingestText, setIngestText] = useState("");

  // AI Notes state
  const [noteDepth, setNoteDepth] = useState<"executive" | "standard" | "comprehensive">("standard");
  const [noteFocusTopic, setNoteFocusTopic] = useState("");
  const [generatingNote, setGeneratingNote] = useState(false);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [editNoteTitle, setEditNoteTitle] = useState("");
  const [editNoteBody, setEditNoteBody] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [highlightQuote, setHighlightQuote] = useState("");
  const [highlightMemo, setHighlightMemo] = useState("");
  const [highlightColor, setHighlightColor] = useState<"indigo" | "emerald" | "amber">("indigo");

  // Nova Tutor state
  const [tutorMode, setTutorMode] = useState<
    "socratic" | "direct" | "exam_coach" | "guided" | "casual"
  >("socratic");
  const [selectedTutorSessionId, setSelectedTutorSessionId] = useState<string | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string>("main");
  const [tutorInput, setTutorInput] = useState("");
  const [sendingTutor, setSendingTutor] = useState(false);
  const [listeningMic, setListeningMic] = useState(false);

  // Tutor Me state
  const [tutorMeTopic, setTutorMeTopic] = useState("");
  const [generatingLesson, setGeneratingLesson] = useState(false);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [interruptKind, setInterruptKind] = useState<"clarify" | "analogy" | "question">("clarify");
  const [interruptPrompt, setInterruptPrompt] = useState("");
  const [interruptBusy, setInterruptBusy] = useState(false);

  const { data, isLoading, error } = useQuery<StudySetDetailResponse>({
    queryKey: ["study-set", studySetId],
    queryFn: () =>
      fetchJson<StudySetDetailResponse>(
        `/api/study-sets/${studySetId}`,
        undefined,
        "Failed to load study set"
      ),
  });

  // Sync offline notes snapshot when data loads
  useEffect(() => {
    if (!data?.notes) return;
    saveOfflineNotes(
      data.notes.map((n) => ({
        id: n.id,
        studySetId,
        title: n.title,
        depthMode: n.depthMode,
        contentMarkdown: n.contentMarkdown,
        version: n.version,
        updatedAt: n.updatedAt,
      }))
    ).catch(() => {});
  }, [data?.notes, studySetId]);

  const novaSessions = useMemo(
    () => (data?.tutorSessions ?? []).filter((s) => s.sessionKind === "nova"),
    [data?.tutorSessions]
  );
  const tutorMeLessons = useMemo(
    () => (data?.tutorSessions ?? []).filter((s) => s.sessionKind === "tutor_me"),
    [data?.tutorSessions]
  );

  const effectiveInspectedDocId = inspectedDocId ?? data?.documents[0]?.id ?? null;
  const effectiveSelectedNoteId = selectedNoteId ?? data?.notes[0]?.id ?? null;
  const effectiveTutorSessionId = selectedTutorSessionId ?? novaSessions[0]?.id ?? null;
  const effectiveLessonId = selectedLessonId ?? tutorMeLessons[0]?.id ?? null;

  // Document pages query for Split Source Inspector
  const docWindowStart = Math.max(1, Math.floor((inspectedPage - 1) / 10) * 10 + 1);
  const { data: docPagesData, isFetching: fetchingDocPages } = useQuery<{
    document: StudySetDetailResponse["documents"][number];
    pages: StudySetDetailResponse["pagesPreview"];
    figures: StudySetDetailResponse["figures"];
  }>({
    queryKey: ["doc-pages", effectiveInspectedDocId, docWindowStart],
    enabled: Boolean(effectiveInspectedDocId),
    queryFn: () =>
      fetchJson(
        `/api/documents/${effectiveInspectedDocId}?page=${docWindowStart}&limit=10`,
        undefined,
        "Failed to load source pages"
      ),
  });

  // Tutor messages query
  const { data: tutorData, refetch: refetchTutor } = useQuery<{
    sessions: Array<{ id: string; title: string; mode: string }>;
    messages: TutorMessageRecord[];
    activeSessionId: string | null;
  }>({
    queryKey: ["tutor-messages", studySetId, effectiveTutorSessionId, activeBranchId],
    enabled: activeTab === "tutor" || Boolean(effectiveTutorSessionId),
    queryFn: () => {
      const params = new URLSearchParams({ studySetId });
      if (effectiveTutorSessionId) params.set("sessionId", effectiveTutorSessionId);
      if (activeBranchId) params.set("branchId", activeBranchId);
      return fetchJson(`/api/tutor?${params.toString()}`, undefined, "Failed to fetch Nova Tutor messages");
    },
  });

  const activeNote = useMemo(
    () => data?.notes.find((n) => n.id === effectiveSelectedNoteId) ?? data?.notes[0] ?? null,
    [data?.notes, effectiveSelectedNoteId]
  );

  const jumpToCitation = (cit: CitationRef) => {
    setInspectedDocId(cit.documentId);
    setInspectedPage(Math.max(1, cit.pageNumber || 1));
    setActiveCitationHighlight(cit);
    setShowInspector(true);
    setStatusNotice(`Jumped to ${cit.documentTitle} · Page ${cit.pageNumber}`);
  };

  const advanceIngestionJob = async (jobId: string) => {
    let safety = 0;
    while (safety < 80) {
      safety++;
      const res = await fetch(`/api/ingest/${jobId}`, { method: "POST" });
      const payload = await parseJsonResponse<{
        ingestion: { status: string; processedPages: number; totalPages: number };
      }>(res, "Ingestion step failed");
      const ing = payload.ingestion;
      setUploadProgressLabel(
        `Indexing pages ${ing.processedPages}/${Math.max(1, ing.totalPages)}...`
      );
      if (ing.status !== "processing") {
        break;
      }
    }
  };

  const handleFileUpload = async (file: File) => {
    setErrorBanner(null);
    setUploading(true);
    setUploadProgressLabel(`Uploading ${file.name}...`);
    try {
      let jobId = "";
      let status = "";
      let documentId = "";

      if (file.size > 3.5 * 1024 * 1024) {
        // Vercel serverless request body limit is 4.5MB -> slice into 2.8MB chunks
        const chunkSize = Math.floor(2.8 * 1024 * 1024);
        const totalChunks = Math.ceil(file.size / chunkSize);
        const uploadId = crypto.randomUUID();

        for (let idx = 0; idx < totalChunks; idx++) {
          setUploadProgressLabel(
            `Uploading chunk ${idx + 1}/${totalChunks} (${file.name})...`
          );
          const slice = file.slice(idx * chunkSize, (idx + 1) * chunkSize);
          const fd = new FormData();
          fd.append("studySetId", studySetId);
          fd.append("uploadId", uploadId);
          fd.append("chunkIndex", String(idx));
          fd.append("totalChunks", String(totalChunks));
          fd.append("filename", file.name);
          fd.append("mimeType", file.type || "application/octet-stream");
          fd.append("chunk", slice, file.name);

          const res = await fetch("/api/ingest/upload-chunk", {
            method: "POST",
            body: fd,
          });
          const json = await parseJsonResponse<{
            jobId?: string;
            documentId?: string;
            ingestion?: { status?: string };
          }>(res, "Chunk upload failed");
          if (json.jobId) {
            jobId = json.jobId;
            documentId = json.documentId ?? "";
            status = json.ingestion?.status ?? "processing";
          }
        }
      } else {
        const fd = new FormData();
        fd.append("studySetId", studySetId);
        fd.append("file", file);
        const res = await fetch("/api/ingest", { method: "POST", body: fd });
        const json = await parseJsonResponse<{
          jobId: string;
          documentId: string;
          ingestion?: { status?: string };
        }>(res, "File upload failed");
        jobId = json.jobId;
        documentId = json.documentId;
        status = json.ingestion?.status ?? "ready";
      }

      if (status === "processing" && jobId) {
        await advanceIngestionJob(jobId);
      }
      if (documentId) setInspectedDocId(documentId);
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice(`Ingested "${file.name}" and indexed pages into hybrid RAG.`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      setUploadProgressLabel("");
    }
  };

  const handleUrlOrTextIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setUploading(true);
    setUploadProgressLabel(`Ingesting ${ingestMode}...`);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studySetId,
          mode: ingestMode,
          url: ingestMode !== "text" ? ingestUrl : undefined,
          title: ingestTitle || undefined,
          textContent: ingestText || undefined,
        }),
      });
      const json = await parseJsonResponse<{ documentId?: string }>(res, "Ingestion failed");
      setIngestUrl("");
      setIngestTitle("");
      setIngestText("");
      if (json.documentId) setInspectedDocId(json.documentId);
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice("Source ingested cleanly into study set index.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Ingestion failed");
    } finally {
      setUploading(false);
      setUploadProgressLabel("");
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm("Remove this document and its indexed chunks from the study set?")
    ) {
      return;
    }
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/documents/${docId}`, { method: "DELETE" });
      await parseJsonResponse(res, "Failed to remove document");
      if (inspectedDocId === docId) setInspectedDocId(null);
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice("Removed document and purged associated vector chunks.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to remove document");
    }
  };

  const handleGenerateNote = async () => {
    setGeneratingNote(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studySetId,
          depthMode: noteDepth,
          focusTopic: noteFocusTopic.trim() || undefined,
        }),
      });
      const json = await parseJsonResponse<{ note: { id: string } }>(res, "Failed to generate note");
      setSelectedNoteId(json.note.id);
      setEditingNote(false);
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice("Generated citation-locked AI study note.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to generate note");
    } finally {
      setGeneratingNote(false);
    }
  };

  const startEditingActiveNote = () => {
    if (!activeNote) return;
    setEditNoteTitle(activeNote.title);
    setEditNoteBody(activeNote.contentMarkdown);
    setEditingNote(true);
  };

  const handleSaveNoteEdits = async () => {
    if (!activeNote) return;
    setSavingNote(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: activeNote.id,
          title: editNoteTitle,
          contentMarkdown: editNoteBody,
          expectedVersion: activeNote.version,
        }),
      });
      await parseJsonResponse(res, "Failed to update note");
      setEditingNote(false);
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice("Saved note revisions.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to save note");
    } finally {
      setSavingNote(false);
    }
  };

  const handleAddHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !highlightQuote.trim()) return;
    setErrorBanner(null);
    const nextHighlights: NoteHighlight[] = [
      ...(activeNote.highlightsJson ?? []),
      {
        id: crypto.randomUUID(),
        quote: highlightQuote.trim(),
        note: highlightMemo.trim() || undefined,
        color: highlightColor,
        createdAt: new Date().toISOString(),
      },
    ];
    try {
      const res = await fetch("/api/notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: activeNote.id,
          highlightsJson: nextHighlights,
        }),
      });
      await parseJsonResponse(res, "Failed to save highlight");
      setHighlightQuote("");
      setHighlightMemo("");
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice("Saved highlight & inline annotation.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to save highlight");
    }
  };

  const handleSaveOfflineCheck = async () => {
    if (!activeNote) return;
    await saveOfflineNotes([
      {
        id: activeNote.id,
        studySetId,
        title: activeNote.title,
        depthMode: activeNote.depthMode,
        contentMarkdown: activeNote.contentMarkdown,
        version: activeNote.version,
        updatedAt: activeNote.updatedAt,
      },
    ]);
    const cached = await getOfflineNotes();
    setStatusNotice(
      `Cached "${activeNote.title}" locally in IndexedDB (${cached.length} total offline note(s)).`
    );
  };

  const handleCreateFlashcardFromSelection = async (selectedText: string) => {
    setErrorBanner(null);
    try {
      let deckId = data?.decks[0]?.id;
      if (!deckId) {
        const deckRes = await fetch("/api/flashcards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_deck",
            title: `${data?.studySet.title ?? "Study Set"} Deck`,
            studySetId,
          }),
        });
        const deckJson = await parseJsonResponse<{ deck?: { id: string } }>(
          deckRes,
          "Could not initialize deck"
        );
        deckId = deckJson.deck?.id;
      }
      if (!deckId) {
        setErrorBanner("Could not initialize deck for flashcard creation.");
        return;
      }
      const cardRes = await fetch("/api/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_card",
          deckId,
          cardType: "concept_definition",
          front: `Explain this concept from ${data?.studySet.title ?? "your notes"}:`,
          back: selectedText.slice(0, 1000),
        }),
      });
      await parseJsonResponse(cardRes, "Failed to create flashcard");
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice("Created new FSRS flashcard from selected text!");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to create flashcard");
    }
  };

  const handleCreateTutorSession = async () => {
    setErrorBanner(null);
    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_session",
          studySetId,
          title: `${data?.studySet.title ?? "Study"} (${tutorMode})`,
          mode: tutorMode,
        }),
      });
      const json = await parseJsonResponse<{ session?: { id: string } }>(
        res,
        "Failed to create Nova session"
      );
      if (json.session) {
        setSelectedTutorSessionId(json.session.id);
        setActiveBranchId("main");
        await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
        await refetchTutor();
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to create Nova session");
    }
  };

  const handleSendTutorMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!tutorInput.trim()) return;
    setSendingTutor(true);
    setErrorBanner(null);
    try {
      let sid = effectiveTutorSessionId;
      if (!sid) {
        const cr = await fetch("/api/tutor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_session",
            studySetId,
            title: `${data?.studySet.title ?? "Study"} Nova Chat`,
            mode: tutorMode,
          }),
        });
        const cj = await parseJsonResponse<{ session?: { id: string } }>(
          cr,
          "Failed to open Nova session"
        );
        sid = cj.session?.id ?? "";
        if (sid) setSelectedTutorSessionId(sid);
      }
      if (!sid) throw new Error("Failed to open Nova session");

      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_message",
          sessionId: sid,
          content: tutorInput.trim(),
          mode: tutorMode,
          branchId: activeBranchId,
        }),
      });
      await parseJsonResponse(res, "Failed to send message");
      setTutorInput("");
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      await refetchTutor();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Tutor request failed");
    } finally {
      setSendingTutor(false);
    }
  };

  const handleTogglePin = async (messageId: string) => {
    setErrorBanner(null);
    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_pin", messageId }),
      });
      await parseJsonResponse(res, "Failed updating message pin");
      await refetchTutor();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed updating pin");
    }
  };

  const handleResetSession = async () => {
    if (!effectiveTutorSessionId) return;
    setErrorBanner(null);
    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_session", sessionId: effectiveTutorSessionId }),
      });
      await parseJsonResponse(res, "Failed resetting conversation");
      await refetchTutor();
      setStatusNotice("Conversation reset cleanly.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Reset failed");
    }
  };

  const handleSpeakText = async (text: string) => {
    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tts", text: text.slice(0, 1200) }),
      });
      const json = await parseJsonResponse<{
        mode?: string;
        mimeType?: string;
        base64?: string;
      }>(res, "Speech synthesis failed");
      if (json.mode === "audio" && json.base64) {
        const audio = new Audio(`data:${json.mimeType};base64,${json.base64}`);
        void audio.play();
      } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 800)));
      }
    } catch {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 800)));
      }
    }
  };

  const handleVoiceMic = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setErrorBanner("Browser Web Speech API recognition is unavailable here; type your prompt below.");
      return;
    }
    const rec = new Rec();
    rec.lang = "en-US";
    setListeningMic(true);
    rec.onresult = (evt) => {
      const transcript = evt.results[0]?.[0]?.transcript ?? "";
      setTutorInput((prev) => `${prev ? `${prev} ` : ""}${transcript}`);
    };
    rec.onerror = () => setListeningMic(false);
    rec.onend = () => setListeningMic(false);
    rec.start();
  };

  const handleGenerateTutorMe = async () => {
    setGeneratingLesson(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/tutor-me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_lesson",
          studySetId,
          topic: tutorMeTopic.trim() || undefined,
        }),
      });
      const json = await parseJsonResponse<{ lesson: { id: string } }>(
        res,
        "Failed to generate Tutor Me lesson"
      );
      setSelectedLessonId(json.lesson.id);
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
      setStatusNotice("Generated interactive whiteboard lesson!");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Lesson generation failed");
    } finally {
      setGeneratingLesson(false);
    }
  };

  const activeLesson = useMemo(() => {
    const found = tutorMeLessons.find((l) => l.id === effectiveLessonId) ?? tutorMeLessons[0];
    if (!found) return null;
    const state = (found.lessonStateJson ?? {}) as {
      slides?: TutorMeSlide[];
      currentSlideIndex?: number;
      completedSlides?: number[];
      interactions?: Array<{
        slideIndex: number;
        kind: string;
        prompt: string;
        reply: string;
        isDemo: boolean;
      }>;
      isDemo?: boolean;
    };
    return { record: found, state };
  }, [tutorMeLessons, effectiveLessonId]);

  const handleAdvanceSlide = async (nextIdx: number) => {
    if (!activeLesson) return;
    setErrorBanner(null);
    try {
      const res = await fetch("/api/tutor-me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "advance_slide",
          sessionId: activeLesson.record.id,
          slideIndex: nextIdx,
        }),
      });
      await parseJsonResponse(res, "Failed advancing whiteboard slide");
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed advancing slide");
    }
  };

  const handleInterruptLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLesson || !interruptPrompt.trim()) return;
    setInterruptBusy(true);
    setErrorBanner(null);
    try {
      const idx = activeLesson.state.currentSlideIndex ?? 0;
      const res = await fetch("/api/tutor-me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "interrupt",
          sessionId: activeLesson.record.id,
          slideIndex: idx,
          kind: interruptKind,
          prompt: interruptPrompt.trim(),
        }),
      });
      await parseJsonResponse(res, "Failed sending lesson interruption");
      setInterruptPrompt("");
      await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Lesson interaction failed");
    } finally {
      setInterruptBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading Study Set Studio...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-[var(--rose)]/30 bg-[var(--rose-soft)] p-6 text-sm text-[var(--rose)]">
        Unable to load study set. It may have been deleted or belongs to another user.
      </div>
    );
  }

  const currentDoc =
    data.documents.find((d) => d.id === effectiveInspectedDocId) ?? data.documents[0];
  const currentPages = docPagesData?.pages ?? [];
  const inspectedPageObj =
    currentPages.find((p) => p.pageNumber === inspectedPage) ?? currentPages[0] ?? null;
  const pageFigures = (docPagesData?.figures ?? data.figures).filter(
    (f) => f.documentId === currentDoc?.id && f.pageNumber === (inspectedPageObj?.pageNumber ?? inspectedPage)
  );

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div>
          <Link
            href="/dashboard"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Workspace Dashboard
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-ink)]">
              {data.studySet.title}
            </h1>
            <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
              {data.studySet.subjectTag || "General"}
            </span>
          </div>
          {data.studySet.description && (
            <p className="mt-1 text-sm text-[var(--text-muted)]">{data.studySet.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/flashcards"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-elevated)]"
          >
            <Layers className="h-3.5 w-3.5" />
            Decks ({data.decks.length})
          </Link>
          <Link
            href="/quizzes"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-elevated)]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Quizzes ({data.quizzes.length})
          </Link>
          <button
            type="button"
            onClick={() => setShowInspector((s) => !s)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)]"
          >
            {showInspector ? (
              <>
                <PanelRightClose className="h-4 w-4" />
                Hide Source Viewer
              </>
            ) : (
              <>
                <PanelRightOpen className="h-4 w-4" />
                Open Source Viewer
              </>
            )}
          </button>
        </div>
      </header>

      {statusNotice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-[var(--emerald)]/30 bg-[var(--emerald-soft)] px-4 py-2.5 text-xs font-medium text-[var(--emerald)]"
        >
          <span>{statusNotice}</span>
          <button type="button" onClick={() => setStatusNotice(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-[var(--rose)]/30 bg-[var(--rose-soft)] px-4 py-2.5 text-xs font-medium text-[var(--rose)]"
        >
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav aria-label="Study Set Modules" className="flex flex-wrap gap-2">
        {(
          [
            { id: "sources", label: `Sources (${data.documents.length})`, icon: UploadCloud },
            { id: "notes", label: `AI Notes (${data.notes.length})`, icon: FileText },
            { id: "tutor", label: "Nova Tutor", icon: MessageSquare },
            { id: "tutor-me", label: "Tutor Me Slides", icon: Play },
            { id: "graph", label: `Knowledge Graph (${data.concepts.length})`, icon: Network },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                active
                  ? "bg-[var(--accent)] text-white"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div
          className={
            showInspector
              ? "min-w-0 lg:col-span-7 space-y-5"
              : "min-w-0 lg:col-span-12 space-y-5"
          }
        >
          {/* SOURCES TAB */}
          {activeTab === "sources" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
                <h2 className="text-base font-bold text-[var(--text-ink)]">
                  Ingest Course Materials
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Upload PDFs (including 500+ page textbooks via chunked streaming), PPTX, DOCX,
                  Markdown, TXT, images/handwritten notes, audio/video, web articles, or YouTube
                  links.
                </p>

                <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-6 text-center hover:border-[var(--accent)] transition-colors">
                  <UploadCloud className="mb-2 h-7 w-7 text-[var(--accent)]" />
                  <span className="text-sm font-semibold text-[var(--text-ink)]">
                    {uploading ? uploadProgressLabel : "Choose file or drag document here (up to 100 MB)"}
                  </span>
                  <span className="mt-1 text-xs text-[var(--text-muted)]">
                    PDF, PPTX, DOCX, TXT, MD, PNG/JPG/WEBP, MP3/WAV/MP4
                  </span>
                  <input
                    type="file"
                    disabled={uploading}
                    className="sr-only"
                    accept=".pdf,.pptx,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.webm,.mp4"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(f);
                      e.target.value = "";
                    }}
                  />
                </label>

                <form onSubmit={handleUrlOrTextIngest} className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setIngestMode("web")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        ingestMode === "web"
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--bg-elevated)] text-[var(--text-ink)]"
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5" /> Web Article
                    </button>
                    <button
                      type="button"
                      onClick={() => setIngestMode("youtube")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        ingestMode === "youtube"
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--bg-elevated)] text-[var(--text-ink)]"
                      }`}
                    >
                      <Video className="h-3.5 w-3.5" /> YouTube URL
                    </button>
                    <button
                      type="button"
                      onClick={() => setIngestMode("text")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        ingestMode === "text"
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--bg-elevated)] text-[var(--text-ink)]"
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" /> Paste Text / Transcript
                    </button>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      placeholder="Source title (optional)"
                      value={ingestTitle}
                      onChange={(e) => setIngestTitle(e.target.value)}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                    />
                    {ingestMode !== "text" && (
                      <input
                        type="url"
                        required
                        placeholder={
                          ingestMode === "youtube"
                            ? "https://www.youtube.com/watch?v=..."
                            : "https://example.edu/article"
                        }
                        value={ingestUrl}
                        onChange={(e) => setIngestUrl(e.target.value)}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                      />
                    )}
                  </div>

                  {(ingestMode === "text" || ingestMode === "youtube") && (
                    <textarea
                      rows={3}
                      required={ingestMode === "text"}
                      placeholder={
                        ingestMode === "youtube"
                          ? "Optional fallback transcript if public captions are disabled..."
                          : "Paste lecture transcript, notes, or article text..."
                      }
                      value={ingestText}
                      onChange={(e) => setIngestText(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                    />
                  )}

                  <button
                    type="submit"
                    disabled={uploading}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                  >
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    Ingest Source
                  </button>
                </form>
              </div>

              {/* Document Inventory */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
                <h2 className="text-base font-bold text-[var(--text-ink)]">Attached Sources</h2>
                {data.documents.length === 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">
                    No documents attached yet. Upload a PDF, slide deck, or article above to unlock
                    citation-locked notes, Nova Tutor, quizzes, and knowledge graphs.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {data.documents.map((doc) => {
                      const job = data.ingestionJobs.find((j) => j.documentId === doc.id);
                      const isInspected = currentDoc?.id === doc.id;
                      return (
                        <li
                          key={doc.id}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                            isInspected
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]/40"
                              : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedDocId(doc.id);
                                setInspectedPage(1);
                                setShowInspector(true);
                              }}
                              className="truncate text-left text-sm font-semibold text-[var(--text-ink)] hover:underline"
                            >
                              {doc.title}
                            </button>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                              <span className="uppercase">{doc.sourceType}</span>
                              <span>·</span>
                              <span>{doc.pageCount} page(s)</span>
                              <span>·</span>
                              <span>{Math.max(1, Math.round(doc.byteSize / 1024))} KB</span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  doc.status === "ready"
                                    ? "bg-[var(--emerald-soft)] text-[var(--emerald)]"
                                    : doc.status === "failed"
                                    ? "bg-[var(--rose-soft)] text-[var(--rose)]"
                                    : "bg-[var(--amber-soft)] text-[var(--amber)]"
                                }`}
                              >
                                {doc.status}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {job && job.status === "processing" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setUploading(true);
                                  await advanceIngestionJob(job.id);
                                  await qc.invalidateQueries({ queryKey: ["study-set", studySetId] });
                                  setUploading(false);
                                }}
                                className="rounded-lg bg-[var(--amber)] px-2.5 py-1.5 text-xs font-semibold text-white"
                              >
                                Resume ({job.processedPages}/{job.totalPages})
                              </button>
                            )}
                            <a
                              href={`/api/documents/${doc.id}?download=true`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                              title="Download source file"
                              aria-label={`Download ${doc.title}`}
                            >
                              <Download className="h-4 w-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDeleteDocument(doc.id)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--rose)] hover:bg-[var(--rose-soft)]"
                              title="Delete source"
                              aria-label={`Delete ${doc.title}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* AI NOTES TAB */}
          {activeTab === "notes" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[var(--text-ink)]">
                    Generate Citation-Locked Study Notes
                  </h2>
                  <div className="flex gap-1.5">
                    {(["executive", "standard", "comprehensive"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setNoteDepth(d)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                          noteDepth === d
                            ? "bg-[var(--accent)] text-white"
                            : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    placeholder="Optional focus topic (e.g., ATP synthase chemiosmosis)..."
                    value={noteFocusTopic}
                    onChange={(e) => setNoteFocusTopic(e.target.value)}
                    className="w-full min-w-0 sm:flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={generatingNote}
                    onClick={handleGenerateNote}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                  >
                    {generatingNote ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Generate AI Notes
                  </button>
                </div>

                {data.notes.length > 0 && (
                  <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-3">
                    {data.notes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setSelectedNoteId(n.id);
                          setEditingNote(false);
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          activeNote?.id === n.id
                            ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]"
                            : "bg-[var(--bg-elevated)] text-[var(--text-ink)]"
                        }`}
                      >
                        {n.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activeNote ? (
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                    <div>
                      <h3 className="text-lg font-bold text-[var(--text-ink)]">{activeNote.title}</h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span className="capitalize">{activeNote.depthMode} mode</span>
                        <span>·</span>
                        <span>v{activeNote.version}</span>
                        {activeNote.isDemo && (
                          <span className="rounded bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold text-[var(--amber)]">
                            [Demo Mode]
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={editingNote ? () => setEditingNote(false) : startEditingActiveNote}
                        className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold"
                      >
                        {editingNote ? "Cancel Edit" : "Edit Markdown"}
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveOfflineCheck}
                        className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold"
                      >
                        Save Offline
                      </button>
                      <a
                        href={`/api/notes/export?noteId=${activeNote.id}&format=md`}
                        className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold"
                      >
                        .MD
                      </a>
                      <a
                        href={`/api/notes/export?noteId=${activeNote.id}&format=obsidian`}
                        className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold"
                      >
                        Obsidian
                      </a>
                      <a
                        href={`/api/notes/export?noteId=${activeNote.id}&format=pdf`}
                        className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold"
                      >
                        PDF
                      </a>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Print
                      </button>
                    </div>
                  </div>

                  {editingNote ? (
                    <div className="space-y-3">
                      <input
                        type="text"
                        value={editNoteTitle}
                        onChange={(e) => setEditNoteTitle(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-semibold"
                      />
                      <textarea
                        rows={14}
                        value={editNoteBody}
                        onChange={(e) => setEditNoteBody(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono-code text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingNote}
                        onClick={handleSaveNoteEdits}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                      >
                        {savingNote && <Loader2 className="h-4 w-4 animate-spin" />}
                        Save Changes
                      </button>
                    </div>
                  ) : (
                    <div className="font-serif-reading">
                      <SafeMarkdown
                        markdown={activeNote.contentMarkdown}
                        citations={activeNote.citationsJson}
                        onCitationClick={jumpToCitation}
                        onAskSelection={(text) => {
                          setActiveTab("tutor");
                          setTutorInput(`Explain this passage from my notes: "${text.slice(0, 300)}"`);
                        }}
                        onCreateFlashcardFromSelection={handleCreateFlashcardFromSelection}
                      />
                    </div>
                  )}

                  {/* Persistent Highlights & Inline Memos */}
                  <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3">
                    <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <Highlighter className="h-3.5 w-3.5" />
                      Saved Highlights & Annotations ({activeNote.highlightsJson?.length ?? 0})
                    </h4>
                    <form onSubmit={handleAddHighlight} className="grid gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        required
                        placeholder="Highlight key quote..."
                        value={highlightQuote}
                        onChange={(e) => setHighlightQuote(e.target.value)}
                        className="sm:col-span-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Annotation memo..."
                        value={highlightMemo}
                        onChange={(e) => setHighlightMemo(e.target.value)}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <select
                          aria-label="Highlight color"
                          value={highlightColor}
                          onChange={(e) =>
                            setHighlightColor(e.target.value as "indigo" | "emerald" | "amber")
                          }
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                        >
                          <option value="indigo">Indigo</option>
                          <option value="emerald">Emerald</option>
                          <option value="amber">Amber</option>
                        </select>
                        <button
                          type="submit"
                          className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Save
                        </button>
                      </div>
                    </form>
                    {(activeNote.highlightsJson ?? []).length > 0 && (
                      <ul className="space-y-1.5">
                        {activeNote.highlightsJson.map((h) => (
                          <li
                            key={h.id}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-xs"
                          >
                            <span className="font-semibold text-[var(--text-ink)]">&ldquo;{h.quote}&rdquo;</span>
                            {h.note && <p className="mt-0.5 text-[var(--text-muted)]">Note: {h.note}</p>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-sm text-[var(--text-muted)]">
                  Click &ldquo;Generate AI Notes&rdquo; above to synthesize citation-locked notes from
                  your study set documents.
                </div>
              )}
            </div>
          )}

          {/* NOVA TUTOR TAB */}
          {activeTab === "tutor" && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-ink)]">
                    Nova AI Tutor (Citation-Locked)
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Branch: <code>{activeBranchId}</code> · Grounded in {data.studySet.title}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Tutor Mode"
                    value={tutorMode}
                    onChange={(e) =>
                      setTutorMode(
                        e.target.value as "socratic" | "direct" | "exam_coach" | "guided" | "casual"
                      )
                    }
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="socratic">Socratic</option>
                    <option value="direct">Direct Explanation</option>
                    <option value="exam_coach">Exam Coach</option>
                    <option value="guided">Guided Lesson</option>
                    <option value="casual">Casual Study Buddy</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleCreateTutorSession}
                    className="rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold"
                  >
                    New Chat
                  </button>
                  <button
                    type="button"
                    onClick={handleResetSession}
                    disabled={!effectiveTutorSessionId}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-muted)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset
                  </button>
                </div>
              </div>

              {(tutorData?.sessions ?? novaSessions).length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {(tutorData?.sessions ?? novaSessions).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedTutorSessionId(s.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                        effectiveTutorSessionId === s.id
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                      }`}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              )}

              <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                {(tutorData?.messages ?? []).length === 0 ? (
                  <p className="rounded-xl bg-[var(--bg-elevated)]/60 p-4 text-xs text-[var(--text-muted)]">
                    Ask Nova any question about your uploaded materials. Every factual claim includes
                    verified page citations you can inspect in the Source Viewer.
                  </p>
                ) : (
                  (tutorData?.messages ?? []).map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-xl border p-3.5 ${
                        msg.role === "user"
                          ? "ml-6 border-[var(--accent)]/30 bg-[var(--accent-soft)]/50"
                          : "mr-4 border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span className="font-bold uppercase tracking-wider">
                          {msg.role === "user" ? "You" : `Nova (${msg.branchId})`}
                          {msg.isDemo ? " · Demo Mode" : ""}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleTogglePin(msg.id)}
                            className={`rounded p-1 hover:bg-[var(--bg-elevated)] ${
                              msg.isPinned ? "text-[var(--amber)]" : ""
                            }`}
                            title="Pin message"
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveBranchId(`branch-${msg.id.slice(0, 6)}`)}
                            className="rounded p-1 hover:bg-[var(--bg-elevated)]"
                            title="Fork conversation branch from here"
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSpeakText(msg.content)}
                            className="rounded p-1 hover:bg-[var(--bg-elevated)]"
                            title="Read aloud"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <SafeMarkdown
                        markdown={msg.content}
                        citations={msg.citationsJson}
                        onCitationClick={jumpToCitation}
                      />
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendTutorMessage} className="flex gap-2">
                <button
                  type="button"
                  onClick={handleVoiceMic}
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                    listeningMic
                      ? "border-[var(--rose)] bg-[var(--rose-soft)] text-[var(--rose)]"
                      : "border-[var(--border-subtle)] text-[var(--text-ink)]"
                  }`}
                  title="Voice question"
                  aria-label="Speak question to Nova"
                >
                  <Mic className="h-4 w-4" />
                </button>
                <input
                  type="text"
                  value={tutorInput}
                  onChange={(e) => setTutorInput(e.target.value)}
                  placeholder="Ask Nova about a concept, proof, diagram, or exam trap..."
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={sendingTutor || !tutorInput.trim()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {sendingTutor ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Ask
                </button>
              </form>
            </div>
          )}

          {/* TUTOR ME TAB */}
          {activeTab === "tutor-me" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
                <h2 className="text-base font-bold text-[var(--text-ink)]">
                  Tutor Me — Interactive Whiteboard Lesson
                </h2>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Focus topic (optional)..."
                    value={tutorMeTopic}
                    onChange={(e) => setTutorMeTopic(e.target.value)}
                    className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={generatingLesson}
                    onClick={handleGenerateTutorMe}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                  >
                    {generatingLesson ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    Start Interactive Lesson
                  </button>
                </div>
              </div>

              {activeLesson?.state.slides && activeLesson.state.slides.length > 0 ? (
                (() => {
                  const slides = activeLesson.state.slides!;
                  const idx = Math.min(
                    slides.length - 1,
                    Math.max(0, activeLesson.state.currentSlideIndex ?? 0)
                  );
                  const slide = slides[idx];
                  return (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                          Slide {idx + 1} of {slides.length}
                          {activeLesson.state.isDemo ? " · Demo Mode" : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSpeakText(slide.narration)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-semibold"
                          >
                            <Volume2 className="h-3.5 w-3.5" /> Read Narration
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleAdvanceSlide(idx - 1)}
                            className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            disabled={idx >= slides.length - 1}
                            onClick={() => handleAdvanceSlide(idx + 1)}
                            className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40"
                          >
                            Next Slide
                          </button>
                        </div>
                      </div>

                      <h3 className="text-xl font-bold text-[var(--text-ink)]">{slide.title}</h3>

                      {/* Interactive Whiteboard Canvas Blocks */}
                      <div className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-4">
                        {slide.whiteboardBlocks.map((b, bIdx) => (
                          <div
                            key={bIdx}
                            className={`rounded-xl p-3 text-sm ${
                              b.kind === "formula"
                                ? "border border-[var(--accent)]/40 bg-[var(--bg-surface)] font-mono-code text-[var(--accent)]"
                                : b.kind === "callout"
                                ? "border border-[var(--amber)]/40 bg-[var(--amber-soft)] text-[var(--text-ink)]"
                                : b.kind === "heading"
                                ? "font-bold text-[var(--text-ink)]"
                                : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                            }`}
                          >
                            {b.text}
                          </div>
                        ))}
                      </div>

                      <p className="text-sm leading-relaxed text-[var(--text-ink)]">{slide.narration}</p>
                      <div className="rounded-xl bg-[var(--emerald-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--emerald)]">
                        Key Takeaway: {slide.keyTakeaway}
                      </div>

                      {/* Real-time Interruption Bar */}
                      <form
                        onSubmit={handleInterruptLesson}
                        className="space-y-2 border-t border-[var(--border-subtle)] pt-3"
                      >
                        <div className="flex flex-wrap gap-2">
                          {(["clarify", "analogy", "question"] as const).map((k) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setInterruptKind(k)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                                interruptKind === k
                                  ? "bg-[var(--accent)] text-white"
                                  : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                              }`}
                            >
                              {k === "analogy" ? "Give Analogy" : k}
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            required
                            placeholder="Interrupt Tutor Me: ask for an analogy, simpler explanation, or follow-up..."
                            value={interruptPrompt}
                            onChange={(e) => setInterruptPrompt(e.target.value)}
                            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                          />
                          <button
                            type="submit"
                            disabled={interruptBusy}
                            className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white"
                          >
                            {interruptBusy ? "Thinking..." : "Interrupt"}
                          </button>
                        </div>
                      </form>

                      {(activeLesson.state.interactions ?? []).length > 0 && (
                        <div className="space-y-2">
                          {activeLesson.state.interactions!.slice(-3).map((inter, iIdx) => (
                            <div
                              key={iIdx}
                              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                            >
                              <p className="font-semibold text-[var(--accent)]">
                                [{inter.kind}] {inter.prompt}
                              </p>
                              <p className="mt-1 text-[var(--text-ink)]">{inter.reply}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-sm text-[var(--text-muted)]">
                  Start an interactive lesson above to get step-by-step whiteboard slides and
                  real-time clarifications.
                </div>
              )}
            </div>
          )}

          {/* KNOWLEDGE GRAPH TAB */}
          {activeTab === "graph" && (
            <KnowledgeGraphView
              concepts={data.concepts}
              onLaunchTutor={(topic) => {
                setActiveTab("tutor");
                setTutorInput(`Help me master the concept "${topic}" using my study set materials.`);
              }}
              onLaunchNotes={(topic) => {
                setActiveTab("notes");
                setNoteFocusTopic(topic);
              }}
            />
          )}
        </div>

        {/* SPLIT SOURCE INSPECTOR */}
        {showInspector && (
          <aside
            aria-label="Split Source Viewer"
            className="min-w-0 lg:col-span-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4 h-fit lg:sticky lg:top-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <h2 className="truncate text-sm font-bold text-[var(--text-ink)]">
                  Source Viewer {currentDoc ? `· ${currentDoc.title}` : ""}
                </h2>
              </div>
              {currentDoc && (
                <div className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs">
                  <button
                    type="button"
                    disabled={inspectedPage <= 1}
                    onClick={() => setInspectedPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 font-semibold disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="px-1.5 font-medium text-[var(--text-muted)]">
                    p.{inspectedPage} / {Math.max(1, currentDoc.pageCount)}
                  </span>
                  <button
                    type="button"
                    disabled={inspectedPage >= currentDoc.pageCount}
                    onClick={() =>
                      setInspectedPage((p) => Math.min(Math.max(1, currentDoc.pageCount), p + 1))
                    }
                    className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 font-semibold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>

            {activeCitationHighlight && (
              <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-3 text-xs">
                <p className="font-bold text-[var(--accent)]">
                  Cited Excerpt ({activeCitationHighlight.documentTitle} · Page{" "}
                  {activeCitationHighlight.pageNumber}
                  {activeCitationHighlight.startSec != null
                    ? ` · ${activeCitationHighlight.startSec}s`
                    : ""}
                  ):
                </p>
                <p className="mt-1 text-[var(--text-ink)]">{activeCitationHighlight.excerpt}</p>
              </div>
            )}

            {fetchingDocPages ? (
              <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading source page...
              </div>
            ) : inspectedPageObj ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--text-ink)]">
                    {inspectedPageObj.label || `Page ${inspectedPageObj.pageNumber}`}
                  </span>
                  {inspectedPageObj.ocrUsed && (
                    <span className="rounded bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold text-[var(--amber)]">
                      OCR Extracted
                    </span>
                  )}
                  {inspectedPageObj.startSec != null && (
                    <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">
                      {inspectedPageObj.startSec}s – {inspectedPageObj.endSec ?? inspectedPageObj.startSec}s
                    </span>
                  )}
                </div>

                <pre className="max-h-[380px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-xs leading-relaxed text-[var(--text-ink)]">
                  {inspectedPageObj.textContent}
                </pre>

                {pageFigures.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Extracted Figures & Bounding Boxes ({pageFigures.length})
                    </h3>
                    {pageFigures.map((fig) => (
                      <div
                        key={fig.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
                      >
                        <p className="font-semibold text-[var(--text-ink)]">
                          {fig.caption} ({fig.figureType})
                        </p>
                        {fig.boundingBoxJson && (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            BBox: x={fig.boundingBoxJson.x}, y={fig.boundingBoxJson.y},{" "}
                            {fig.boundingBoxJson.width}×{fig.boundingBoxJson.height}
                          </p>
                        )}
                        {currentDoc && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`/api/documents/${currentDoc.id}?figureId=${fig.id}`}
                            alt={fig.caption}
                            className="mt-2 max-h-44 rounded-lg border border-[var(--border-subtle)] object-contain"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="py-6 text-xs text-[var(--text-muted)]">
                Select or upload a source document to view extracted page text, timestamps, and
                figures alongside AI answers.
              </p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
