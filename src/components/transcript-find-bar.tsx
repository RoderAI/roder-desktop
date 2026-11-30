import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import { transcriptRowsSearchText, type TranscriptRow } from "@/lib/transcript-rows";

export type TranscriptFindMatch = {
  rowIndex: number;
  rowKey: string;
  matchIndexInRow: number;
  start: number;
  length: number;
};

const ALL_HIGHLIGHT_NAME = "roder-transcript-find";
const ACTIVE_HIGHLIGHT_NAME = "roder-transcript-find-active";

export function findTranscriptMatches(rows: readonly TranscriptRow[], query: string): TranscriptFindMatch[] {
  if (!query) return [];
  const needle = query.toLowerCase();
  const matches: TranscriptFindMatch[] = [];

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const text = transcriptRowsSearchText([row]);
    if (!text) continue;
    const haystack = text.toLowerCase();
    let startIndex = 0;
    let matchIndexInRow = 0;
    while (startIndex <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, startIndex);
      if (found === -1) break;
      matches.push({ rowIndex, rowKey: row.key, matchIndexInRow, start: found, length: needle.length });
      matchIndexInRow += 1;
      startIndex = found + needle.length;
    }
  }
  return matches;
}

export function stepTranscriptFindIndex(currentIndex: number, total: number, delta: 1 | -1): number {
  if (total <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= total) return delta > 0 ? 0 : total - 1;
  return (currentIndex + delta + total) % total;
}

export function shouldInterceptTranscriptFind(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return true;
  if (target.closest(".xterm, [data-find-scope='terminal']")) return false;
  if (target.closest("[role='dialog'], [aria-modal='true']")) return false;
  return true;
}

type HighlightRegistryLike = {
  set: (name: string, highlight: unknown) => void;
  delete: (name: string) => boolean;
};

function cssHighlights(): HighlightRegistryLike | null {
  if (typeof globalThis.CSS === "undefined" || !("highlights" in globalThis.CSS)) {
    return null;
  }
  return (globalThis.CSS as unknown as { highlights?: HighlightRegistryLike }).highlights ?? null;
}

export function syncTranscriptFindHighlights(
  viewport: HTMLElement | null,
  query: string,
  activeMatch: TranscriptFindMatch | null,
): () => void {
  const registry = cssHighlights();
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  const clear = () => {
    registry?.delete(ALL_HIGHLIGHT_NAME);
    registry?.delete(ACTIVE_HIGHLIGHT_NAME);
  };

  if (!registry || !HighlightCtor || !viewport || !query || typeof document === "undefined") {
    clear();
    return clear;
  }

  const needle = query.toLowerCase();
  const allRanges: Range[] = [];
  const activeRanges: Range[] = [];
  const rowElements = viewport.querySelectorAll<HTMLElement>("[data-index]");

  for (const rowElement of rowElements) {
    const rowIndex = Number.parseInt(rowElement.dataset.index ?? "", 10);
    const isActiveRow = activeMatch !== null && rowIndex === activeMatch.rowIndex;
    let occurrenceInRow = 0;
    const walker = document.createTreeWalker(rowElement, NodeFilter.SHOW_TEXT);
    let currentNode = walker.nextNode();
    while (currentNode) {
      const textValue = currentNode.nodeValue;
      if (textValue) {
        const lower = textValue.toLowerCase();
        let searchFrom = 0;
        while (searchFrom <= lower.length - needle.length) {
          const found = lower.indexOf(needle, searchFrom);
          if (found === -1) {
            break;
          }
          const range = document.createRange();
          range.setStart(currentNode, found);
          range.setEnd(currentNode, found + needle.length);
          allRanges.push(range);
          if (isActiveRow && occurrenceInRow === activeMatch.matchIndexInRow) {
            activeRanges.push(range);
          }
          occurrenceInRow += 1;
          searchFrom = found + needle.length;
        }
      }
      currentNode = walker.nextNode();
    }
  }

  if (allRanges.length > 0) registry.set(ALL_HIGHLIGHT_NAME, new HighlightCtor(...allRanges));
  else registry.delete(ALL_HIGHLIGHT_NAME);
  if (activeRanges.length > 0) registry.set(ACTIVE_HIGHLIGHT_NAME, new HighlightCtor(...activeRanges));
  else registry.delete(ACTIVE_HIGHLIGHT_NAME);
  return clear;
}

export type TranscriptFindBarProps = {
  open: boolean;
  query: string;
  matchCount: number;
  activeMatchIndex: number;
  inputRef?: RefObject<HTMLInputElement | null>;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
};

export function TranscriptFindBar({
  open,
  query,
  matchCount,
  activeMatchIndex,
  inputRef,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}: TranscriptFindBarProps): React.JSX.Element | null {
  if (!open) {
    return null;
  }

  const counterText = matchCount > 0 && activeMatchIndex >= 0 ? `${activeMatchIndex + 1} / ${matchCount}` : "0 / 0";

  return (
    <>
      <style>{`::highlight(${ALL_HIGHLIGHT_NAME}){background-color:color-mix(in srgb,var(--primary) 22%,transparent);color:inherit;}::highlight(${ACTIVE_HIGHLIGHT_NAME}){background-color:color-mix(in srgb,var(--primary) 42%,transparent);color:inherit;}`}</style>
      <div
        data-transcript-find-bar=""
        role="search"
        aria-label="Find in thread"
        className="absolute right-4 top-2 z-30 flex items-center gap-1 rounded-xl bg-popover/95 px-2.5 py-1 text-base text-foreground shadow-sm ring-1 ring-border/70"
      >
        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder="Find in thread"
          aria-label="Find in thread"
          className="h-6 w-48 bg-transparent text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground"
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (event.shiftKey) {
                onPrevious();
              } else {
                onNext();
              }
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
        />
        <span
          data-transcript-find-count=""
          className="min-w-10 text-right text-xs font-medium tabular-nums text-muted-foreground"
        >
          {counterText}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="shrink-0 rounded-md"
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          disabled={matchCount === 0}
          onClick={onPrevious}
        >
          <ChevronUp className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="shrink-0 rounded-md"
          aria-label="Next match"
          title="Next match (Enter)"
          disabled={matchCount === 0}
          onClick={onNext}
        >
          <ChevronDown className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="shrink-0 rounded-md"
          aria-label="Close find bar"
          title="Close (Escape)"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </>
  );
}
