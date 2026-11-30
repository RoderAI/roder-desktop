import { CheckCircle2, ChevronDown, ExternalLink, RefreshCw, Send, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  relativePathForFinding,
  stripReviewPriorityPrefix,
  type ActiveAiReview,
} from "@/components/review-panel/review-types";
import type { ReviewPriority, ReviewPublisherDescriptor } from "@/lib/roder-ipc";
import { cn } from "@/lib/utils";

const priorityTone: Record<ReviewPriority, string> = {
  p0: "bg-destructive/15 text-destructive",
  p1: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  p2: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  p3: "bg-muted text-muted-foreground",
};

export function ReviewAiFindingsBanner({
  review,
  running,
  publishers,
  publishing,
  repositoryRoot,
  onSelectPath,
  onOpenPublish,
  onDismiss,
}: {
  review: ActiveAiReview | null;
  running: boolean;
  publishers: ReviewPublisherDescriptor[];
  publishing: boolean;
  repositoryRoot?: string;
  onSelectPath: (path: string) => void;
  onOpenPublish: () => void;
  onDismiss: () => void;
}): React.JSX.Element | null {
  const [expanded, setExpanded] = useState(true);

  if (!running && !review) {
    return null;
  }

  if (running && !review) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 border-b border-border bg-muted/30 px-3 py-2 text-sm text-foreground"
      >
        <RefreshCw className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
        <span>Running AI review on uncommitted changes…</span>
      </div>
    );
  }

  if (!review) {
    return null;
  }

  const findings = review.output?.findings ?? [];
  const canPublish = publishers.length > 0 && !publishing;

  return (
    <section
      aria-label="AI Review findings"
      className="border-b border-border bg-muted/25 px-3 py-2.5"
      data-ai-review-id={review.reviewId}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex min-w-0 items-center gap-1.5 rounded-md text-left text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          <Sparkles className="size-3.5 shrink-0 text-primary" />
          <span>
            AI Review · {findings.length} {findings.length === 1 ? "finding" : "findings"}
          </span>
          {review.output?.overallCorrectness ? (
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
              {review.output.overallCorrectness}
            </span>
          ) : null}
          <ChevronDown
            className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")}
          />
        </button>

        {running && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <RefreshCw className="size-3 animate-spin" />
            Updating…
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          {review.published ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-3 shrink-0" />
              Published {review.published.publishedFindings}
              {review.published.url ? (
                <button
                  type="button"
                  className="ml-1 inline-flex items-center gap-0.5 underline underline-offset-2"
                  onClick={() => void window.roderDesktop.openExternal(review.published!.url!)}
                >
                  Open
                  <ExternalLink className="size-3" />
                </button>
              ) : null}
            </span>
          ) : null}
          {publishers.length > 0 && (
            <Button variant="outline" size="sm" disabled={!canPublish} onClick={onOpenPublish}>
              <Send className="size-3" />
              {publishing ? "Publishing…" : "Publish"}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss AI review"
            title="Dismiss AI review"
            onClick={onDismiss}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="mt-2 space-y-2">
          {review.output?.overallExplanation ? (
            <p className="text-sm font-normal text-muted-foreground">{review.output.overallExplanation}</p>
          ) : null}

          {findings.length === 0 ? (
            <p className="text-sm font-normal text-muted-foreground">AI review finished with no issues found.</p>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {findings.map((finding, index) => {
                const displayPath = relativePathForFinding(finding.codeLocation.absoluteFilePath, repositoryRoot);
                const lineRange =
                  finding.codeLocation.lineRange.start === finding.codeLocation.lineRange.end
                    ? `L${finding.codeLocation.lineRange.start}`
                    : `L${finding.codeLocation.lineRange.start}–${finding.codeLocation.lineRange.end}`;
                return (
                  <li
                    key={`${displayPath}:${finding.codeLocation.lineRange.start}:${index}`}
                    className="rounded-lg bg-card p-2.5 ring-1 ring-border/70"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold uppercase",
                          priorityTone[finding.priority] ?? priorityTone.p2,
                        )}
                      >
                        {finding.priority}
                      </span>
                      <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
                        {stripReviewPriorityPrefix(finding.title)}
                      </span>
                      <button
                        type="button"
                        className="rounded-md px-1.5 py-0.5 font-mono text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={() => onSelectPath(displayPath)}
                      >
                        {displayPath}:{lineRange}
                      </button>
                    </div>
                    {finding.body ? (
                      <p className="mt-1 text-sm font-normal text-muted-foreground">{finding.body}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
