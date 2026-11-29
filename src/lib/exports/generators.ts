import path from "node:path";
import crypto from "node:crypto";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { CitationRef } from "@/db/schema";

export interface ExportableCard {
  id: string;
  front: string;
  back: string;
  cardType: string;
  clozeText?: string | null;
  tags?: string[];
}

export interface ExportableNote {
  title: string;
  depthMode: string;
  contentMarkdown: string;
  citations: CitationRef[];
  studySetTitle: string;
  subjectTag: string;
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, " ").replace(/"/g, '""');
  return `"${safe}"`;
}

export function exportFlashcardsCsv(cards: ExportableCard[]): string {
  const header = "Front,Back,Type,Tags";
  const rows = cards.map((c) => {
    const front = c.cardType === "cloze" && c.clozeText ? c.clozeText : c.front;
    const tags = (c.tags ?? [c.cardType]).join(" ");
    return [
      escapeCsvCell(front),
      escapeCsvCell(c.back),
      escapeCsvCell(c.cardType),
      escapeCsvCell(tags),
    ].join(",");
  });
  return [header, ...rows].join("\n");
}

export function exportFlashcardsAnkiTsv(cards: ExportableCard[], deckTitle: string): string {
  const safeDeck = deckTitle.replace(/[\r\n\t]/g, " ");
  const lines = [
    "#separator:tab",
    "#html:false",
    "#notetype:Basic",
    `#deck:${safeDeck}`,
    "#tags column:3",
  ];
  for (const c of cards) {
    const front = (c.cardType === "cloze" && c.clozeText ? c.clozeText : c.front)
      .replace(/[\t\r\n]+/g, " ")
      .trim();
    const back = c.back.replace(/[\t\r\n]+/g, " ").trim();
    const tags = (c.tags ?? [c.cardType]).join("_").replace(/\s+/g, "_");
    lines.push(`${front}\t${back}\t${tags}`);
  }
  return lines.join("\n");
}

export async function exportFlashcardsApkg(
  cards: ExportableCard[],
  deckTitle: string
): Promise<Buffer> {
  const initSqlJs = (await import("sql.js")).default;
  const wasmPath = path.resolve(process.cwd(), "node_modules", "sql.js", "dist", "sql-wasm.wasm");
  const SQL = await initSqlJs({
    locateFile: () => wasmPath,
  });
  const db = new SQL.Database();

  const nowSec = Math.floor(Date.now() / 1000);
  const deckId = Math.floor(Date.now());
  const modelId = deckId + 1;

  const models = {
    [String(modelId)]: {
      id: modelId,
      name: "LearnForge Basic",
      type: 0,
      mod: nowSec,
      usn: -1,
      sortf: 0,
      did: deckId,
      tmpls: [
        {
          name: "Card 1",
          ord: 0,
          qfmt: "{{Front}}",
          afmt: "{{FrontSide}}<hr id=answer>{{Back}}",
          bqfmt: "",
          bafmt: "",
          did: null,
        },
      ],
      flds: [
        { name: "Front", ord: 0, sticky: false, rtl: false, font: "Arial", size: 20 },
        { name: "Back", ord: 1, sticky: false, rtl: false, font: "Arial", size: 20 },
      ],
      css: ".card { font-family: sans-serif; font-size: 18px; text-align: center; }",
    },
  };

  const decks = {
    "1": { id: 1, name: "Default", mod: nowSec, usn: -1, desc: "" },
    [String(deckId)]: { id: deckId, name: deckTitle, mod: nowSec, usn: -1, desc: "Exported from LearnForge AI" },
  };

  db.run(`
    CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
    CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
    CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
    CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
    CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
  `);

  db.run(
    `INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, '{}', ?, ?, '{}', '{}')`,
    [nowSec, nowSec, nowSec * 1000, JSON.stringify(models), JSON.stringify(decks)]
  );

  cards.forEach((c, index) => {
    const noteId = deckId + 100 + index * 2;
    const cardId = noteId + 1;
    const front = c.cardType === "cloze" && c.clozeText ? c.clozeText : c.front;
    const flds = `${front}\x1f${c.back}`;
    const guid = crypto.createHash("sha1").update(c.id).digest("hex").slice(0, 10);
    db.run(
      `INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, 0, 0, '')`,
      [noteId, guid, modelId, nowSec, c.cardType, flds, front.slice(0, 64)]
    );
    db.run(
      `INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 2500, 0, 0, 0, 0, 0, 0, '')`,
      [cardId, noteId, deckId, nowSec, index + 1]
    );
  });

  const sqliteBytes = db.export();
  db.close();

  const zip = new JSZip();
  zip.file("collection.anki2", sqliteBytes);
  zip.file("media", "{}");
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

export function exportNoteMarkdown(note: ExportableNote): string {
  const citLines =
    note.citations.length > 0
      ? `\n\n## Verified Sources\n${note.citations
          .map(
            (c) =>
              `- **[${c.citationId}]** ${c.documentTitle} (Page ${c.pageNumber}): "${c.excerpt.slice(0, 140)}..."`
          )
          .join("\n")}`
      : "";
  return `# ${note.title}\n\n> Study Set: ${note.studySetTitle} | Depth: ${note.depthMode}\n\n${note.contentMarkdown}${citLines}\n`;
}

export function exportObsidianMarkdown(note: ExportableNote): string {
  const slugTag = note.subjectTag.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const frontmatter = [
    "---",
    `title: "${note.title.replace(/"/g, '\\"')}"`,
    `study_set: "[[${note.studySetTitle}]]"`,
    `depth: ${note.depthMode}`,
    `tags: [learnforge, ${slugTag || "study"}]`,
    `exported_at: ${new Date().toISOString()}`,
    "---",
    "",
  ].join("\n");

  const citLinks =
    note.citations.length > 0
      ? `\n\n## Source Links\n${note.citations
          .map((c) => `- [[${c.documentTitle}#Page ${c.pageNumber}]] (${c.citationId})`)
          .join("\n")}`
      : "";

  return `${frontmatter}# ${note.title}\n\n${note.contentMarkdown}${citLinks}\n`;
}

export async function exportTextDocumentPdf(
  title: string,
  subtitle: string,
  markdownBody: string
): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 52;
  const maxWidth = pageWidth - margin * 2;

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const drawWrapped = (text: string, size: number, bold: boolean, color = rgb(0.08, 0.1, 0.16)) => {
    const font = bold ? fontBold : fontRegular;
    // Strip characters unsupported by WinAnsi StandardFonts cleanly
    const safe = text.replace(/[^\x20-\x7E\n]/g, " ");
    const paragraphs = safe.split("\n");
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        y -= size * 0.8;
        continue;
      }
      let line = "";
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
          if (y < margin + size * 2) {
            page = pdf.addPage([pageWidth, pageHeight]);
            y = pageHeight - margin;
          }
          page.drawText(line, { x: margin, y, size, font, color });
          y -= size * 1.45;
          line = word;
        } else {
          line = candidate;
        }
      }
      if (line) {
        if (y < margin + size * 2) {
          page = pdf.addPage([pageWidth, pageHeight]);
          y = pageHeight - margin;
        }
        page.drawText(line, { x: margin, y, size, font, color });
        y -= size * 1.5;
      }
    }
  };

  drawWrapped(title, 18, true, rgb(0.15, 0.22, 0.65));
  drawWrapped(subtitle, 10, false, rgb(0.4, 0.45, 0.55));
  y -= 8;
  drawWrapped(markdownBody, 11, false);

  return Buffer.from(await pdf.save());
}
