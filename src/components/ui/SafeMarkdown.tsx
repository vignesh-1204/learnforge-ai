"use client";

import React from "react";
import katex from "katex";
import type { CitationRef } from "@/db/schema";

interface SafeMarkdownProps {
  markdown: string;
  citations?: CitationRef[];
  onCitationClick?: (cit: CitationRef) => void;
  onAskSelection?: (selectedText: string) => void;
  onCreateFlashcardFromSelection?: (selectedText: string) => void;
}

function renderMathSafe(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false, // Prevents javascript: URL injection inside TeX
    });
  } catch {
    return expr;
  }
}

function renderInlineTokens(
  line: string,
  citationMap: Map<string, CitationRef>,
  onCitationClick?: (cit: CitationRef) => void
): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  // Match inline math ($...$), inline code (`...`), bold (**...**), or citation ([cit-...])
  const tokenRegex = /(\$[^$\n]+?\$|`[^`\n]+?`|\*\*[^*\n]+?\*\*|\[(cit-[a-zA-Z0-9-]+)\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("$") && token.endsWith("$")) {
      const html = renderMathSafe(token.slice(1, -1), false);
      parts.push(
        <span
          key={`math-${keyIdx++}`}
          className="inline-block align-middle"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`code-${keyIdx++}`}
          className="font-mono-code rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[0.86em] text-[var(--accent)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={`bold-${keyIdx++}`} className="font-semibold text-[var(--text-ink)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (match[2]) {
      const citId = match[2];
      const cit = citationMap.get(citId);
      if (cit) {
        parts.push(
          <button
            key={`cit-${keyIdx++}`}
            type="button"
            onClick={() => onCitationClick?.(cit)}
            className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition-colors"
            title={`${cit.documentTitle} · Page ${cit.pageNumber}`}
          >
            <span>p.{cit.pageNumber}</span>
          </button>
        );
      } else {
        parts.push(
          <span
            key={`cit-unverified-${keyIdx++}`}
            className="mx-0.5 inline-block rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs text-[var(--text-muted)]"
          >
            [{citId}]
          </span>
        );
      }
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export function SafeMarkdown({
  markdown,
  citations = [],
  onCitationClick,
  onAskSelection,
  onCreateFlashcardFromSelection,
}: SafeMarkdownProps) {
  const [selectedText, setSelectedText] = React.useState("");
  const citationMap = React.useMemo(
    () => new Map(citations.map((c) => [c.citationId, c])),
    [citations]
  );

  const handleMouseUp = () => {
    if (!onAskSelection && !onCreateFlashcardFromSelection) return;
    const sel = window.getSelection()?.toString().trim() ?? "";
    setSelectedText(sel.length >= 8 ? sel.slice(0, 600) : "");
  };

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <div key={`pre-${i}`} className="my-3 overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[#0f172a] p-4 text-slate-100">
          {lang && (
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {lang}
            </div>
          )}
          <pre className="font-mono-code text-xs leading-relaxed">{codeLines.join("\n")}</pre>
        </div>
      );
      continue;
    }

    // Block math $$...$$
    if (trimmed.startsWith("$$")) {
      const mathLines: string[] = [];
      if (trimmed.endsWith("$$") && trimmed.length > 4) {
        mathLines.push(trimmed.slice(2, -2));
        i++;
      } else {
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("$$")) {
          mathLines.push(lines[i]);
          i++;
        }
        i++;
      }
      const html = renderMathSafe(mathLines.join("\n"), true);
      blocks.push(
        <div
          key={`bmath-${i}`}
          className="my-3 overflow-x-auto rounded-lg bg-[var(--bg-elevated)] p-3 text-center"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
      continue;
    }

    // Markdown table
    if (trimmed.startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
      const tableRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const raw = lines[i].trim();
        if (!/^\|[\s:|-]+\|$/.test(raw)) {
          tableRows.push(
            raw
              .slice(1, -1)
              .split("|")
              .map((cell) => cell.trim())
          );
        }
        i++;
      }
      if (tableRows.length > 0) {
        const [head, ...body] = tableRows;
        blocks.push(
          <div key={`tbl-${i}`} className="my-4 overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-[var(--bg-elevated)]">
                <tr>
                  {head.map((cell, ci) => (
                    <th key={ci} scope="col" className="border-b border-[var(--border-subtle)] px-3 py-2 font-semibold">
                      {renderInlineTokens(cell, citationMap, onCitationClick)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((row, ri) => (
                  <tr key={ri} className="border-b border-[var(--border-subtle)] last:border-0">
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 text-[var(--text-muted)]">
                        {renderInlineTokens(cell, citationMap, onCitationClick)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      continue;
    }

    // Callout / blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={`qt-${i}`}
          className="my-3 rounded-r-xl border-l-4 border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3 text-sm text-[var(--text-ink)]"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi} className="leading-relaxed">
              {renderInlineTokens(ql.replace(/^\[!NOTE\]\s*/i, ""), citationMap, onCitationClick)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith("### ")) {
      blocks.push(
        <h3 key={`h3-${i}`} className="mt-5 mb-2 text-base font-semibold text-[var(--text-ink)]">
          {renderInlineTokens(trimmed.slice(4), citationMap, onCitationClick)}
        </h3>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith("## ")) {
      blocks.push(
        <h2 key={`h2-${i}`} className="mt-6 mb-2.5 text-lg font-bold text-[var(--text-ink)]">
          {renderInlineTokens(trimmed.slice(3), citationMap, onCitationClick)}
        </h2>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith("# ")) {
      blocks.push(
        <h1 key={`h1-${i}`} className="mt-4 mb-3 text-xl font-bold text-[var(--text-ink)]">
          {renderInlineTokens(trimmed.slice(2), citationMap, onCitationClick)}
        </h1>
      );
      i++;
      continue;
    }

    // Bullet lists
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      const items: string[] = [];
      while (
        i < lines.length &&
        (lines[i].trim().startsWith("- ") || lines[i].trim().startsWith("* "))
      ) {
        items.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--text-ink)]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item, citationMap, onCitationClick)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--text-ink)]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item, citationMap, onCitationClick)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={`p-${i}`} className="my-2.5 max-w-[75ch] text-sm leading-7 text-[var(--text-ink)]">
        {renderInlineTokens(trimmed, citationMap, onCitationClick)}
      </p>
    );
    i++;
  }

  return (
    <div onMouseUp={handleMouseUp} className="relative">
      {selectedText && (onAskSelection || onCreateFlashcardFromSelection) && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs">
          <span className="font-medium text-[var(--text-ink)]">
            Selected: &ldquo;{selectedText.slice(0, 64)}...&rdquo;
          </span>
          {onAskSelection && (
            <button
              type="button"
              onClick={() => {
                onAskSelection(selectedText);
                setSelectedText("");
              }}
              className="rounded-lg bg-[var(--accent)] px-2.5 py-1 font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Ask Nova
            </button>
          )}
          {onCreateFlashcardFromSelection && (
            <button
              type="button"
              onClick={() => {
                onCreateFlashcardFromSelection(selectedText);
                setSelectedText("");
              }}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-semibold text-[var(--text-ink)]"
            >
              Create Flashcard
            </button>
          )}
        </div>
      )}
      <div>{blocks}</div>
      {citations && citations.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5 text-xs">
          <span className="font-semibold text-[var(--text-muted)]">Grounded Sources:</span>
          {citations.map((cit) => (
            <button
              key={`footer-${cit.citationId}`}
              type="button"
              onClick={() => onCitationClick?.(cit)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition-colors"
              title={`${cit.documentTitle} · Page ${cit.pageNumber}`}
            >
              <span>p.{cit.pageNumber}</span>
              <span className="max-w-32 truncate opacity-75">({cit.documentTitle})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
