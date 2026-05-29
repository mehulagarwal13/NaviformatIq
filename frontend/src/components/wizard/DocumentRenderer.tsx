import { useMemo } from "react";
import type { ReviewDiff } from "@/types/api";
import {
  computeWordDiff,
  getOriginalHighlights,
  getProposedHighlights,
} from "@/lib/diffUtils";

/* ── Types ──────────────────────────────────────────────────────────── */

interface DocumentRendererProps {
  /** Array of section-level diffs from the run. */
  diffs: ReviewDiff[];
  /** Which version to render: "original" or "proposed". */
  mode: "original" | "proposed";
  /** Whether to show diff highlighting. */
  showHighlights: boolean;
  /** Optional filename shown at top of document. */
  filename?: string;
}

/* ── Helpers ────────────────────────────────────────────────────────── */

/**
 * Detect a markdown-style heading (# H1, ## H2, etc.) or ALL-CAPS
 * short lines that look like headings.
 */
function detectHeadingLevel(line: string): number | null {
  const hashMatch = line.match(/^(#{1,6})\s/);
  if (hashMatch) return hashMatch[1].length;
  // All-caps short line with no trailing period → probably a heading
  if (
    line.length > 0 &&
    line.length < 80 &&
    line === line.toUpperCase() &&
    !line.endsWith(".")
  ) {
    return 2;
  }
  return null;
}

/**
 * Parse a text block into structural "paragraphs" — headings, list items,
 * table-like rows, and body paragraphs. This gives the formatted view its
 * document-like feel.
 */
type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list-item"; text: string; marker: string }
  | { kind: "table-row"; cells: string[] }
  | { kind: "empty" };

function parseBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const blocks: Block[] = [];

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      blocks.push({ kind: "empty" });
      continue;
    }

    // Heading detection
    const hLevel = detectHeadingLevel(trimmed);
    if (hLevel) {
      blocks.push({
        kind: "heading",
        level: hLevel,
        text: trimmed.replace(/^#{1,6}\s*/, ""),
      });
      continue;
    }

    // List items: "- item", "* item", "1. item", "• item"
    const listMatch = trimmed.match(
      /^(\d+\.|[-*•])\s+(.*)/
    );
    if (listMatch) {
      blocks.push({
        kind: "list-item",
        marker: listMatch[1],
        text: listMatch[2],
      });
      continue;
    }

    // Table rows: | col1 | col2 | col3 |
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim());
      // Skip divider rows like |---|---|
      if (!cells.every((c) => /^[-:]+$/.test(c))) {
        blocks.push({ kind: "table-row", cells });
        continue;
      }
    }

    // Default: paragraph
    blocks.push({ kind: "paragraph", text: trimmed });
  }

  return blocks;
}

/* ── Highlight rendering ────────────────────────────────────────────── */

function HighlightedText({
  original,
  proposed,
  mode,
  showHighlights,
}: {
  original: string;
  proposed: string;
  mode: "original" | "proposed";
  showHighlights: boolean;
}) {
  const spans = useMemo(() => {
    if (!showHighlights) return null;
    const ops = computeWordDiff(original, proposed);
    return mode === "original"
      ? getOriginalHighlights(ops)
      : getProposedHighlights(ops);
  }, [original, proposed, mode, showHighlights]);

  const text = mode === "original" ? original : proposed;

  if (!showHighlights || !spans) {
    return <>{text}</>;
  }

  return (
    <>
      {spans.map((s, i) => {
        if (!s.highlight) return <span key={i}>{s.text}</span>;
        return (
          <mark
            key={i}
            className={
              mode === "original"
                ? "bg-amber-100/80 text-amber-900 rounded-sm px-[1px]"
                : "bg-emerald-100/80 text-emerald-900 rounded-sm px-[1px]"
            }
          >
            {s.text}
          </mark>
        );
      })}
    </>
  );
}

/* ── Section renderer ───────────────────────────────────────────────── */

function FormattedSection({
  diff,
  mode,
  showHighlights,
}: {
  diff: ReviewDiff;
  mode: "original" | "proposed";
  showHighlights: boolean;
}) {
  const text = mode === "original" ? diff.original : diff.proposed;
  const blocks = useMemo(() => parseBlocks(text), [text]);

  if (!text || text.trim() === "") {
    return (
      <div className="px-6 py-4">
        <p className="italic text-ink-400 text-sm">(empty section)</p>
      </div>
    );
  }

  return (
    <div className="px-6 py-3">
      {/* Section title */}
      <div className="mb-3 pb-2 border-b border-ink-100">
        <h3
          className="text-base font-bold text-ink-800"
          style={{ fontFamily: "'Times New Roman', 'Georgia', serif" }}
        >
          {diff.title || diff.slot_id}
        </h3>
      </div>

      {/* Formatted content */}
      <div
        className="space-y-2 leading-relaxed"
        style={{ fontFamily: "'Times New Roman', 'Georgia', serif" }}
      >
        {blocks.map((block, i) => {
          if (block.kind === "empty") {
            return <div key={i} className="h-2" />;
          }

          if (block.kind === "heading") {
            const Tag = `h${Math.min(block.level + 1, 6)}` as keyof JSX.IntrinsicElements;
            const sizes: Record<number, string> = {
              1: "text-[18px] font-bold mt-4 mb-1",
              2: "text-[16px] font-bold mt-3 mb-1",
              3: "text-[14px] font-semibold mt-2 mb-1",
              4: "text-[13px] font-semibold mt-2 mb-0.5",
              5: "text-[12px] font-semibold mt-1",
              6: "text-[11px] font-semibold mt-1 uppercase tracking-wider",
            };
            return (
              <Tag key={i} className={`text-ink-900 ${sizes[block.level] ?? sizes[3]}`}>
                <HighlightedText
                  original={getBlockText(diff.original, i)}
                  proposed={getBlockText(diff.proposed, i)}
                  mode={mode}
                  showHighlights={showHighlights}
                />
              </Tag>
            );
          }

          if (block.kind === "list-item") {
            const isNumbered = /^\d+\./.test(block.marker);
            return (
              <div key={i} className="flex gap-2 pl-4 text-[13px] text-ink-700">
                <span className="shrink-0 text-ink-400 select-none w-5 text-right">
                  {isNumbered ? block.marker : "•"}
                </span>
                <span>
                  <HighlightedText
                    original={getBlockText(diff.original, i)}
                    proposed={getBlockText(diff.proposed, i)}
                    mode={mode}
                    showHighlights={showHighlights}
                  />
                </span>
              </div>
            );
          }

          if (block.kind === "table-row") {
            return (
              <div
                key={i}
                className="grid gap-0 border border-ink-200 rounded"
                style={{
                  gridTemplateColumns: `repeat(${block.cells.length}, 1fr)`,
                }}
              >
                {block.cells.map((cell, ci) => (
                  <div
                    key={ci}
                    className="px-2 py-1.5 text-[12px] text-ink-700 border-r border-ink-100 last:border-r-0 bg-ink-50/30"
                  >
                    {cell}
                  </div>
                ))}
              </div>
            );
          }

          // paragraph
          return (
            <p key={i} className="text-[13px] text-ink-700 leading-[1.75]">
              <HighlightedText
                original={diff.original}
                proposed={diff.proposed}
                mode={mode}
                showHighlights={showHighlights}
              />
            </p>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Get the text of a specific block index from a full text.
 * Falls back to the full text if the block index is out of range.
 */
function getBlockText(fullText: string, blockIndex: number): string {
  const blocks = parseBlocks(fullText);
  if (blockIndex >= 0 && blockIndex < blocks.length) {
    const b = blocks[blockIndex];
    if (b.kind === "heading") return b.text;
    if (b.kind === "paragraph") return b.text;
    if (b.kind === "list-item") return b.text;
    if (b.kind === "table-row") return b.cells.join(" | ");
  }
  return fullText;
}

/* ── Main document renderer ─────────────────────────────────────────── */

export function DocumentRenderer({
  diffs,
  mode,
  showHighlights,
  filename,
}: DocumentRendererProps) {
  return (
    <div className="bg-white min-h-[600px]">
      {/* Document header — simulates a document page */}
      {filename && (
        <div className="px-6 pt-5 pb-3 border-b border-ink-100">
          <div className="flex items-center gap-2">
            <div
              className="w-1 h-6 rounded-full"
              style={{
                backgroundColor:
                  mode === "original" ? "#0A5A66" : "#059669",
              }}
            />
            <h2
              className="text-sm font-bold text-ink-800 uppercase tracking-wide"
              style={{ fontFamily: "'Times New Roman', 'Georgia', serif" }}
            >
              {filename}
            </h2>
          </div>
        </div>
      )}

      {/* Document body — each section rendered with formatting */}
      <div className="divide-y divide-ink-100/60">
        {diffs.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <p className="text-sm text-ink-400 italic">
              No content changes to display
            </p>
          </div>
        ) : (
          diffs.map((diff) => (
            <FormattedSection
              key={diff.slot_id}
              diff={diff}
              mode={mode}
              showHighlights={showHighlights}
            />
          ))
        )}
      </div>

      {/* Document footer */}
      <div className="px-6 py-3 border-t border-ink-100 mt-4">
        <p className="text-[11px] text-ink-400 text-center">
          {diffs.length} section{diffs.length !== 1 ? "s" : ""}
          {mode === "original"
            ? " — Original Document"
            : " — Updated Document"}
        </p>
      </div>
    </div>
  );
}
