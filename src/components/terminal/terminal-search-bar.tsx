import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";

export const RODER_COMPOSER_APPEND_EVENT = "roder:composer-append";

export type TerminalBufferLineLike = {
  translateToString: (trimRight?: boolean) => string;
};

export type TerminalBufferLike = {
  length: number;
  getLine: (y: number) => TerminalBufferLineLike | undefined;
};

export type TerminalSearchMatch = {
  row: number;
  col: number;
  length: number;
};

export type TerminalSnippetSource = {
  getSelection: () => string;
  buffer: {
    active: TerminalBufferLike;
  };
};

export function findTerminalBufferMatches(buffer: TerminalBufferLike, query: string): TerminalSearchMatch[] {
  if (!query) {
    return [];
  }
  const needle = query.toLowerCase();
  const matches: TerminalSearchMatch[] = [];
  for (let row = 0; row < buffer.length; row += 1) {
    const rawLine = buffer.getLine(row)?.translateToString(true);
    if (!rawLine) {
      continue;
    }
    const haystack = rawLine.toLowerCase();
    let startIndex = 0;
    while (startIndex <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, startIndex);
      if (found === -1) {
        break;
      }
      matches.push({ row, col: found, length: needle.length });
      startIndex = found + needle.length;
    }
  }
  return matches;
}

export function stepTerminalMatchIndex(currentIndex: number, total: number, delta: 1 | -1): number {
  if (total <= 0) {
    return -1;
  }
  if (currentIndex < 0 || currentIndex >= total) {
    return delta > 0 ? 0 : total - 1;
  }
  return (currentIndex + delta + total) % total;
}

export function extractTerminalChatSnippet(terminal: TerminalSnippetSource, maxLines = 40): string {
  const selection = terminal.getSelection().trim();
  if (selection) {
    return wrapInCodeFence(selection);
  }
  const buffer = terminal.buffer.active;
  const collected: string[] = [];
  for (let row = buffer.length - 1; row >= 0 && collected.length < maxLines; row -= 1) {
    const line = buffer.getLine(row)?.translateToString(true) ?? "";
    if (line.trim().length > 0) {
      collected.push(line);
    }
  }
  if (collected.length === 0) {
    return "";
  }
  collected.reverse();
  return wrapInCodeFence(collected.join("\n"));
}

export function dispatchComposerAppend(text: string): boolean {
  if (!text.trim() || typeof window === "undefined") {
    return false;
  }
  window.dispatchEvent(new CustomEvent<{ text: string }>(RODER_COMPOSER_APPEND_EVENT, { detail: { text } }));
  return true;
}

function wrapInCodeFence(content: string): string {
  const fence = content.includes("```") ? "````" : "```";
  return `${fence}\n${content}\n${fence}`;
}

export type TerminalSearchBarProps = {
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

export function TerminalSearchBar({
  open,
  query,
  matchCount,
  activeMatchIndex,
  inputRef,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}: TerminalSearchBarProps): React.JSX.Element | null {
  if (!open) {
    return null;
  }

  const counterText = matchCount > 0 && activeMatchIndex >= 0 ? `${activeMatchIndex + 1} / ${matchCount}` : "0 / 0";

  return (
    <div
      data-find-scope="terminal"
      role="search"
      aria-label="Find in terminal"
      className="absolute right-3 top-2 z-20 flex items-center gap-1 rounded-lg bg-popover/95 px-2 py-1 text-base text-foreground shadow-sm ring-1 ring-border/70"
    >
      <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        placeholder="Find in terminal"
        aria-label="Find in terminal"
        className="h-6 w-40 bg-transparent text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground"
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
        data-terminal-search-count=""
        className="min-w-10 text-right text-xs font-medium tabular-nums text-muted-foreground"
      >
        {counterText}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="shrink-0 rounded-md"
        aria-label="Previous terminal match"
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
        aria-label="Next terminal match"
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
        aria-label="Close terminal search"
        title="Close (Escape)"
        onClick={onClose}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  );
}
