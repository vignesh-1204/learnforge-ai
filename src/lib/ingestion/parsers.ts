import JSZip from "jszip";
import type { BoundingBox } from "@/db/schema";

export interface ExtractedPage {
  pageNumber: number;
  label: string;
  textContent: string;
  ocrUsed: boolean;
  startSec?: number | null;
  endSec?: number | null;
}

export interface ExtractedFigureCandidate {
  pageNumber: number;
  figureIndex: number;
  caption: string;
  ocrDescription: string;
  bbox: BoundingBox;
  bytes?: Buffer;
  mimeType: string;
}

export interface ChunkRecordDraft {
  pageNumber: number;
  chunkIndex: number;
  headingPath: string;
  content: string;
  startSec?: number | null;
  endSec?: number | null;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function stripXmlTags(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<a:br\s*\/?>/gi, "\n")
      .replace(/<\/a:p>/gi, "\n")
      .replace(/<\/w:p>/gi, "\n")
      .replace(/<w:tab\s*\/?>/gi, "\t")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

export function chunkPagesDeterministically(
  pages: ExtractedPage[],
  maxWordsPerChunk = 220,
  overlapWords = 35
): ChunkRecordDraft[] {
  const chunks: ChunkRecordDraft[] = [];
  let globalIdx = 0;

  for (const page of pages) {
    const clean = page.textContent.trim();
    if (!clean) continue;

    // Detect leading markdown/section heading if present
    const firstLine = clean.split("\n")[0]?.trim() ?? "";
    const headingPath = firstLine.startsWith("#")
      ? firstLine.replace(/^#+\s*/, "").slice(0, 80)
      : page.label;

    const words = clean.split(/\s+/);
    if (words.length <= maxWordsPerChunk) {
      chunks.push({
        pageNumber: page.pageNumber,
        chunkIndex: globalIdx++,
        headingPath,
        content: clean,
        startSec: page.startSec ?? null,
        endSec: page.endSec ?? null,
      });
      continue;
    }

    let cursor = 0;
    while (cursor < words.length) {
      const slice = words.slice(cursor, cursor + maxWordsPerChunk).join(" ");
      chunks.push({
        pageNumber: page.pageNumber,
        chunkIndex: globalIdx++,
        headingPath,
        content: slice,
        startSec: page.startSec ?? null,
        endSec: page.endSec ?? null,
      });
      if (cursor + maxWordsPerChunk >= words.length) break;
      cursor += Math.max(1, maxWordsPerChunk - overlapWords);
    }
  }

  return chunks;
}

export async function parsePlainOrMarkdown(buffer: Buffer, isMarkdown: boolean): Promise<ExtractedPage[]> {
  const text = buffer.toString("utf8").replace(/\r\n/g, "\n").trim();
  if (!text) return [];

  if (isMarkdown) {
    const sections = text.split(/(?=^#{1,2}\s+)/m).filter((s) => s.trim().length > 0);
    if (sections.length > 1) {
      return sections.map((sec, idx) => {
        const heading = sec.split("\n")[0]?.replace(/^#+\s*/, "").trim() || `Section ${idx + 1}`;
        return {
          pageNumber: idx + 1,
          label: heading.slice(0, 60),
          textContent: sec.trim(),
          ocrUsed: false,
        };
      });
    }
  }

  // Split long TXT into ~350-word logical pages for accurate page-level citation navigation
  const words = text.split(/\s+/);
  const pages: ExtractedPage[] = [];
  const wordsPerPage = 350;
  for (let i = 0; i < words.length; i += wordsPerPage) {
    const pageNum = Math.floor(i / wordsPerPage) + 1;
    pages.push({
      pageNumber: pageNum,
      label: `Page ${pageNum}`,
      textContent: words.slice(i, i + wordsPerPage).join(" "),
      ocrUsed: false,
    });
  }
  return pages;
}

export async function parseDocxBuffer(buffer: Buffer): Promise<{
  pages: ExtractedPage[];
  figures: ExtractedFigureCandidate[];
}> {
  const zip = await JSZip.loadAsync(buffer);
  const docXmlFile = zip.file("word/document.xml");
  if (!docXmlFile) {
    throw new Error("Invalid DOCX archive: missing word/document.xml");
  }
  const xml = await docXmlFile.async("string");
  const paragraphs = xml
    .split(/<\/w:p>/i)
    .map((p) => stripXmlTags(p))
    .filter((p) => p.length > 0);

  const pages: ExtractedPage[] = [];
  const pageSizeParas = 14;
  for (let i = 0; i < paragraphs.length; i += pageSizeParas) {
    const pageNum = Math.floor(i / pageSizeParas) + 1;
    pages.push({
      pageNumber: pageNum,
      label: `Section ${pageNum}`,
      textContent: paragraphs.slice(i, i + pageSizeParas).join("\n\n"),
      ocrUsed: false,
    });
  }

  const figures: ExtractedFigureCandidate[] = [];
  const mediaEntries = Object.keys(zip.files).filter(
    (name) => name.startsWith("word/media/") && /\.(png|jpe?g|webp|gif)$/i.test(name)
  );
  for (let i = 0; i < mediaEntries.length; i++) {
    const entryName = mediaEntries[i];
    const entryBytes = await zip.file(entryName)?.async("nodebuffer");
    if (!entryBytes) continue;
    const ext = entryName.split(".").pop()?.toLowerCase() ?? "png";
    figures.push({
      pageNumber: Math.min(pages.length || 1, i + 1),
      figureIndex: i + 1,
      caption: `Embedded DOCX figure (${entryName.split("/").pop()})`,
      ocrDescription: "Embedded figure extracted from DOCX media archive",
      bbox: { x: 0.1, y: 0.15, width: 0.8, height: 0.45 },
      bytes: entryBytes,
      mimeType: ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`,
    });
  }

  return { pages, figures };
}

export async function parsePptxBuffer(buffer: Buffer): Promise<{
  pages: ExtractedPage[];
  figures: ExtractedFigureCandidate[];
}> {
  const zip = await JSZip.loadAsync(buffer);
  const slideKeys = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number.parseInt(a.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      const numB = Number.parseInt(b.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      return numA - numB;
    });

  if (slideKeys.length === 0) {
    throw new Error("Invalid PPTX archive: no slides found");
  }

  const pages: ExtractedPage[] = [];
  for (const key of slideKeys) {
    const slideNum = Number.parseInt(key.match(/slide(\d+)\.xml/i)?.[1] ?? "1", 10);
    const slideXml = await zip.file(key)?.async("string");
    const slideText = slideXml ? stripXmlTags(slideXml) : "";

    const notesKey = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    const notesXml = await zip.file(notesKey)?.async("string");
    const notesText = notesXml ? stripXmlTags(notesXml) : "";

    const combined = [slideText, notesText ? `\n[Speaker Notes]\n${notesText}` : ""]
      .filter(Boolean)
      .join("\n")
      .trim();

    pages.push({
      pageNumber: slideNum,
      label: `Slide ${slideNum}`,
      textContent: combined || `Slide ${slideNum} (Visual slide)`,
      ocrUsed: false,
    });
  }

  const figures: ExtractedFigureCandidate[] = [];
  const mediaEntries = Object.keys(zip.files).filter(
    (name) => name.startsWith("ppt/media/") && /\.(png|jpe?g|webp|gif)$/i.test(name)
  );
  for (let i = 0; i < mediaEntries.length; i++) {
    const entryName = mediaEntries[i];
    const entryBytes = await zip.file(entryName)?.async("nodebuffer");
    if (!entryBytes) continue;
    const ext = entryName.split(".").pop()?.toLowerCase() ?? "png";
    figures.push({
      pageNumber: Math.min(pages.length || 1, i + 1),
      figureIndex: i + 1,
      caption: `Slide visual (${entryName.split("/").pop()})`,
      ocrDescription: "Embedded slide figure extracted from PPTX",
      bbox: { x: 0.08, y: 0.18, width: 0.84, height: 0.52 },
      bytes: entryBytes,
      mimeType: ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`,
    });
  }

  return { pages, figures };
}

export async function getPdfPageCount(buffer: Buffer): Promise<number> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const total = pdf.numPages;
  await (pdf as { destroy?: () => Promise<void> }).destroy?.().catch(() => undefined);
  return total;
}

export async function extractPdfPageRange(
  buffer: Buffer,
  startPage: number,
  endPage: number
): Promise<{
  totalPages: number;
  pages: ExtractedPage[];
  figures: ExtractedFigureCandidate[];
}> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const totalPages = pdf.numPages;
  const clampedStart = Math.max(1, startPage);
  const clampedEnd = Math.min(totalPages, endPage);

  const pages: ExtractedPage[] = [];
  const figures: ExtractedFigureCandidate[] = [];

  for (let pageNum = clampedStart; pageNum <= clampedEnd; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const strings: string[] = [];
    let lastY: number | null = null;
    for (const item of textContent.items) {
      if (!("str" in item)) continue;
      const y = Array.isArray(item.transform) ? Number(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
        strings.push("\n");
      }
      strings.push(item.str);
      lastY = y;
    }

    const joined = strings.join(" ").replace(/[ \t]+\n/g, "\n").replace(/ +/g, " ").trim();

    // Detect embedded image/figure operators with bounding box estimate
    try {
      const opList = await page.getOperatorList();
      const imageOps = opList.fnArray.filter(
        (fn: number) => fn === 85 || fn === 82 || fn === 83 // paintImageXObject / paintJpegXObject / paintInlineImageXObject
      );
      if (imageOps.length > 0) {
        for (let figIdx = 0; figIdx < Math.min(imageOps.length, 4); figIdx++) {
          figures.push({
            pageNumber: pageNum,
            figureIndex: figIdx + 1,
            caption: `Figure ${pageNum}.${figIdx + 1}`,
            ocrDescription: joined
              ? `Detected figure region on page ${pageNum} alongside: ${joined.slice(0, 140)}`
              : `Visual diagram/scanned region detected on page ${pageNum}`,
            bbox: {
              x: 0.1,
              y: 0.15 + figIdx * 0.18,
              width: 0.8,
              height: 0.28,
            },
            mimeType: "image/png",
          });
        }
      }
    } catch {
      // Non-fatal: operator list inspection optional on edge PDFs
    }

    pages.push({
      pageNumber: pageNum,
      label: `Page ${pageNum}`,
      textContent: joined || `[Page ${pageNum}: Scanned or visual page requiring OCR]`,
      ocrUsed: joined.length < 25,
    });
  }

  await (pdf as { destroy?: () => Promise<void> }).destroy?.().catch(() => undefined);
  return { totalPages, pages, figures };
}

export function extractHtmlArticleText(html: string, sourceUrl: string): {
  title: string;
  pages: ExtractedPage[];
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeXmlEntities(titleMatch?.[1]?.trim() ?? new URL(sourceUrl).hostname);

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|h1|h2|h3|h4|li|blockquote|div|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const text = decodeXmlEntities(cleaned)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const words = text.split(/\s+/);
  const pages: ExtractedPage[] = [];
  const wordsPerPage = 320;
  for (let i = 0; i < words.length; i += wordsPerPage) {
    const pageNum = Math.floor(i / wordsPerPage) + 1;
    pages.push({
      pageNumber: pageNum,
      label: `Section ${pageNum}`,
      textContent: words.slice(i, i + wordsPerPage).join(" "),
      ocrUsed: false,
    });
  }
  return { title, pages };
}

export function extractYoutubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname === "youtu.be") {
      const id = parsed.pathname.replace("/", "").trim();
      return /^[a-zA-Z0-9_-]{6,15}$/.test(id) ? id : null;
    }
    if (
      parsed.hostname === "www.youtube.com" ||
      parsed.hostname === "youtube.com" ||
      parsed.hostname === "m.youtube.com"
    ) {
      if (parsed.pathname.startsWith("/shorts/")) {
        const id = parsed.pathname.split("/")[2];
        return id && /^[a-zA-Z0-9_-]{6,15}$/.test(id) ? id : null;
      }
      const v = parsed.searchParams.get("v");
      return v && /^[a-zA-Z0-9_-]{6,15}$/.test(v) ? v : null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchYoutubeTranscriptPages(videoId: string): Promise<{
  title: string;
  pages: ExtractedPage[];
  fallbackNotice?: string;
}> {
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  try {
    const res = await fetch(watchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LearnForgeBot/1.0)",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const html = await res.text();
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const title = decodeXmlEntities(
      (titleMatch?.[1] ?? `YouTube Video ${videoId}`).replace(/\s*-\s*YouTube\s*$/i, "").trim()
    );

    const captionMatch = html.match(/"captionTracks":\s*(\[[\s\S]*?\])/);
    if (captionMatch) {
      const tracks = JSON.parse(captionMatch[1]) as Array<{ baseUrl?: string; languageCode?: string }>;
      const preferred =
        tracks.find((t) => t.languageCode?.startsWith("en")) ?? tracks[0];
      if (preferred?.baseUrl && preferred.baseUrl.startsWith("https://")) {
        const capRes = await fetch(preferred.baseUrl, { signal: AbortSignal.timeout(8000) });
        if (capRes.ok) {
          const capXml = await capRes.text();
          const segments: Array<{ start: number; dur: number; text: string }> = [];
          const regex = /<text start="([\d.]+)" dur="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g;
          let m: RegExpExecArray | null;
          while ((m = regex.exec(capXml)) !== null) {
            const text = decodeXmlEntities(m[3].replace(/\n/g, " ")).trim();
            if (text) {
              segments.push({
                start: Number.parseFloat(m[1]),
                dur: Number.parseFloat(m[2]),
                text,
              });
            }
          }
          if (segments.length > 0) {
            const pages: ExtractedPage[] = [];
            for (let i = 0; i < segments.length; i += 15) {
              const slice = segments.slice(i, i + 15);
              const startSec = slice[0].start;
              const endSec = slice[slice.length - 1].start + slice[slice.length - 1].dur;
              const mins = Math.floor(startSec / 60);
              const secs = Math.floor(startSec % 60)
                .toString()
                .padStart(2, "0");
              pages.push({
                pageNumber: pages.length + 1,
                label: `Transcript ${mins}:${secs}`,
                textContent: slice.map((s) => s.text).join(" "),
                ocrUsed: false,
                startSec,
                endSec,
              });
            }
            return { title, pages };
          }
        }
      }
    }

    return {
      title,
      pages: [],
      fallbackNotice:
        "YouTube did not expose an automatic caption track for this video from the server IP. Paste a transcript below or upload a .txt/.srt/.mp3 source.",
    };
  } catch {
    return {
      title: `YouTube Video (${videoId})`,
      pages: [],
      fallbackNotice:
        "YouTube blocked server-side transcript retrieval or timed out. Paste the transcript text directly to ingest with timestamp indexing.",
    };
  }
}
