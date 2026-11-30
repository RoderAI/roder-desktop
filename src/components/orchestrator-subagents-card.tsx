import { ArrowUpRight, Check, ChevronRight, CircleDot, X } from "lucide-react";
import { Collapsible } from "@base-ui/react/collapsible";
import { MessageContent } from "@/components/message-content";
import { computeOwnerInitials, formatOwnerDisplayLabel, ownerAccent } from "@/components/swarm/swarm-ui-format";
import { ShimmerText } from "@/components/tool-timeline-shared";
import type { ToolDisclosureControlProps } from "@/components/tool-disclosure-control";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ConversationMessage } from "@/types/roder";

export type OrchestratorSubagentsCardProps = ToolDisclosureControlProps & {
  messages: ConversationMessage[];
  live?: boolean;
  onOpenSubagentsPanel?: () => void;
};

type RowStatus = "running" | "complete" | "failed";

/** Render a compact collapsible summary of orchestrated subagent calls in the transcript. */
export function OrchestratorSubagentsCard({
  messages,
  onOpenSubagentsPanel,
  onOpenChange,
  open,
}: OrchestratorSubagentsCardProps): React.JSX.Element {
  const counts = countStatuses(messages);
  const summary = formatStatusSummary(counts);

  return (
    <Collapsible.Root
      className="group/subagents-card overflow-hidden rounded-lg bg-card/70 ring-1 ring-border/70"
      onOpenChange={onOpenChange}
      open={open ?? true}
    >
      <header className="flex min-w-0 items-center gap-1.5 px-2.5 py-1.5">
        <Collapsible.Trigger
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-0.5 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[open]/subagents-card:rotate-90"
          />
          <span className="shrink-0 text-sm font-medium text-foreground">Subagents</span>
          <span className="shrink-0 rounded bg-muted/60 px-1 py-px font-mono text-xs font-medium tabular-nums text-muted-foreground">
            {messages.length}
          </span>
          {summary ? (
            <span className="min-w-0 truncate text-xs font-normal text-muted-foreground" title={summary}>
              {summary}
            </span>
          ) : null}
        </Collapsible.Trigger>
        {onOpenSubagentsPanel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Open Swarm"
            className="h-6 shrink-0 gap-1 rounded-md px-1.5 text-xs font-medium text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            onClick={onOpenSubagentsPanel}
          >
            Swarm
            <ArrowUpRight aria-hidden="true" className="size-3" />
          </Button>
        ) : null}
      </header>
      <Collapsible.Panel className="tool-disclosure-panel border-t border-border/50 px-1 py-1">
        <ul className="divide-y divide-border/35">
          {messages.map((message) => (
            <OrchestratorSubagentRow key={message.toolCallId || message.id} message={message} />
          ))}
        </ul>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

function OrchestratorSubagentRow({ message }: { message: ConversationMessage }): React.JSX.Element {
  const meta = message.orchestratorSubagent;
  const rawTitle =
    meta?.title?.trim() || message.toolSubject?.trim() || message.toolSummary?.trim() || message.toolName || "Subagent";
  const displayTitle = formatSubagentTitle(rawTitle);
  const role = meta?.role?.trim() || "subagent";
  const model = meta?.model?.trim() || null;
  const prompt = meta?.prompt?.trim() || message.toolInput?.trim() || null;
  const output = message.toolOutput?.trim() || null;
  const status = messageRowStatus(message);
  const accent = ownerAccent(rawTitle);
  const initials = computeOwnerInitials(displayTitle, rawTitle);

  const summaryProps = {
    rawTitle,
    displayTitle,
    role,
    model,
    status,
    initials,
    badgeClass: accent.badgeClass,
  };

  if (!prompt && !output) {
    return (
      <li className="py-0.5">
        <div className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-accent/60">
          <span aria-hidden="true" className="size-3 shrink-0" />
          <RowSummaryContent {...summaryProps} />
        </div>
      </li>
    );
  }

  return (
    <li className="py-0.5">
      <details className="group/row-details">
        <summary className="flex min-w-0 cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden="true"
            className="size-3 shrink-0 text-muted-foreground transition-transform duration-150 group-open/row-details:rotate-90"
          />
          <RowSummaryContent {...summaryProps} />
        </summary>
        <div className="mt-1 space-y-1.5 pb-1 pl-6 pr-1.5">
          {prompt ? (
            <div>
              <p className="mb-0.5 text-xs font-medium text-muted-foreground">Prompt</p>
              <div className="max-h-48 overflow-auto rounded-md bg-muted/30 px-2.5 py-1.5 text-sm font-normal text-foreground ring-1 ring-border/60">
                <pre className="m-0 whitespace-pre-wrap break-words font-mono text-sm">{prompt}</pre>
              </div>
            </div>
          ) : null}
          {output ? (
            <div>
              <p className="mb-0.5 text-xs font-medium text-muted-foreground">Output</p>
              <div className="max-h-60 overflow-auto rounded-md bg-muted/30 px-2.5 py-1.5 text-sm font-normal text-foreground ring-1 ring-border/60">
                <MessageContent text={output} />
              </div>
            </div>
          ) : null}
        </div>
      </details>
    </li>
  );
}

function RowSummaryContent({
  rawTitle,
  displayTitle,
  role,
  model,
  status,
  initials,
  badgeClass,
}: {
  rawTitle: string;
  displayTitle: string;
  role: string;
  model: string | null;
  status: RowStatus;
  initials: string;
  badgeClass: string;
}): React.JSX.Element {
  return (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] font-mono text-[9px] font-semibold tracking-tight ring-1 ring-inset",
          badgeClass,
        )}
      >
        {initials}
      </span>
      <span className="min-w-0 truncate text-sm font-medium text-foreground" title={rawTitle}>
        {displayTitle}
      </span>
      <span className="max-w-28 shrink-0 truncate text-xs font-normal text-muted-foreground">{role}</span>
      {model ? (
        <span className="max-w-28 min-w-0 shrink truncate font-mono text-xs text-muted-foreground/75" title={model}>
          {model}
        </span>
      ) : null}
      <RowStatusIndicator status={status} />
    </>
  );
}

function RowStatusIndicator({ status }: { status: RowStatus }): React.JSX.Element {
  if (status === "running") {
    return (
      <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
        <CircleDot aria-hidden="true" className="size-3 text-emerald-600 dark:text-emerald-400" />
        <ShimmerText>Running</ShimmerText>
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium text-destructive">
        <X aria-hidden="true" className="size-3" />
        Failed
      </span>
    );
  }
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
      <Check aria-hidden="true" className="size-3 text-emerald-600/80 dark:text-emerald-400/80" />
      Done
    </span>
  );
}

function formatSubagentTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim();
  if (/^@?[a-z0-9]+(?:[_-][a-z0-9]+)+$/u.test(trimmed)) {
    return formatOwnerDisplayLabel(null, trimmed);
  }
  return trimmed;
}

function messageRowStatus(message: ConversationMessage): RowStatus {
  if (message.toolStatus === "failed" || message.status === "failed") {
    return "failed";
  }
  if (message.toolStatus === "running" || message.status === "streaming") {
    return "running";
  }
  return "complete";
}

function countStatuses(messages: ConversationMessage[]): { running: number; completed: number; failed: number } {
  let running = 0;
  let completed = 0;
  let failed = 0;
  for (const message of messages) {
    const status = messageRowStatus(message);
    if (status === "running") {
      running += 1;
    } else if (status === "failed") {
      failed += 1;
    } else {
      completed += 1;
    }
  }
  return { running, completed, failed };
}

function formatStatusSummary(counts: { running: number; completed: number; failed: number }): string {
  if (counts.running === 0 && counts.failed === 0 && counts.completed > 0) {
    return `${counts.completed} done`;
  }
  const parts: string[] = [];
  if (counts.running > 0) {
    parts.push(`${counts.running} running`);
  }
  if (counts.completed > 0) {
    parts.push(`${counts.completed} done`);
  }
  if (counts.failed > 0) {
    parts.push(`${counts.failed} failed`);
  }
  return parts.join(" · ");
}
