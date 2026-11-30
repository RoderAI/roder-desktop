import { useState } from "react";
import type * as React from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronDown, ChevronRight, MessageSquare, Send, Square, Terminal } from "lucide-react";
import { TraceEvents } from "@/components/subagent-trace-events";
import { formatCompactTokens, formatSwarmDuration, issueStatusLabel } from "@/components/swarm/swarm-ui-format";
import { SwarmIssueStatusIcon, SwarmOwnerBadge, SwarmStatusPill } from "@/components/swarm/swarm-ui-shared";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { relativeAge } from "@/lib/relative-age";
import { cn } from "@/lib/utils";
import type { SwarmIssue, SwarmOwner } from "@/types/swarm";

export type SwarmOwnerCardProps = {
  owner: SwarmOwner;
  ownedIssues: SwarmIssue[];
  selected: boolean;
  onSelect: () => void;
  onOpenIssue: (issueId: string) => void;
  onFilterBoardByOwner: (ownerHandle: string) => void;
  onMessageOwner?: (teamId: string, memberId: string, text: string) => Promise<void>;
  onInterruptOwner?: (teamId: string, memberId: string) => Promise<void>;
};

export function SwarmOwnerCard({
  owner,
  ownedIssues,
  selected,
  onSelect,
  onOpenIssue,
  onFilterBoardByOwner,
  onMessageOwner,
  onInterruptOwner,
}: SwarmOwnerCardProps): React.JSX.Element {
  const [showTrace, setShowTrace] = useState(false);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [interrupting, setInterrupting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const canSendMessage = Boolean(owner.canMessage && owner.teamId && owner.memberId && onMessageOwner);
  const canStopOwner = Boolean(owner.canInterrupt && owner.teamId && owner.memberId && onInterruptOwner);

  const handleSendMessage = async (): Promise<void> => {
    const trimmed = draft.trim();
    if (!trimmed || sending || !onMessageOwner || !owner.teamId || !owner.memberId) {
      return;
    }
    setSending(true);
    setActionError(null);
    try {
      await onMessageOwner(owner.teamId, owner.memberId, trimmed);
      setDraft("");
      setComposing(false);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const handleInterrupt = async (): Promise<void> => {
    if (interrupting || !onInterruptOwner || !owner.teamId || !owner.memberId) {
      return;
    }
    setInterrupting(true);
    setActionError(null);
    try {
      await onInterruptOwner(owner.teamId, owner.memberId);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setInterrupting(false);
    }
  };

  return (
    <li
      data-owner-id={owner.id}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "rounded-xl bg-card p-3 ring-1 transition-colors",
        selected ? "bg-accent/25 ring-ring" : "ring-border/70",
      )}
    >
      <SwarmOwnerCardHeader owner={owner} onSelect={onSelect} />
      <SwarmOwnerTelemetry owner={owner} />
      <SwarmOwnerActivitySummary owner={owner} />

      {ownedIssues.length > 0 ? <SwarmOwnerIssuesList issues={ownedIssues} onOpenIssue={onOpenIssue} /> : null}

      <SwarmOwnerActions
        owner={owner}
        showTrace={showTrace}
        composing={composing}
        canSendMessage={canSendMessage}
        canStopOwner={canStopOwner}
        interrupting={interrupting}
        onToggleTrace={() => setShowTrace(!showTrace)}
        onFilterBoard={() => onFilterBoardByOwner(owner.handle)}
        onToggleCompose={() => {
          setComposing(!composing);
          setActionError(null);
        }}
        onInterrupt={() => void handleInterrupt()}
      />

      {composing && canSendMessage ? (
        <SwarmOwnerMessageComposer
          handle={owner.handle}
          draft={draft}
          sending={sending}
          onDraftChange={setDraft}
          onCancel={() => {
            setComposing(false);
            setActionError(null);
          }}
          onSubmit={() => void handleSendMessage()}
        />
      ) : null}

      {actionError ? (
        <p role="alert" className="mt-2 text-sm font-normal text-destructive">
          {actionError}
        </p>
      ) : null}

      {showTrace && owner.trace ? (
        <div className="mt-2">
          <TraceEvents trace={owner.trace} />
        </div>
      ) : null}
    </li>
  );
}

function SwarmOwnerCardHeader({ owner, onSelect }: { owner: SwarmOwner; onSelect: () => void }): React.JSX.Element {
  const showAgentPath = Boolean(owner.agentPath && owner.agentPath !== owner.handle);

  return (
    <div className="flex items-start gap-2.5">
      <SwarmOwnerBadge handle={owner.handle} name={owner.name} role={owner.role} status={owner.status} size="md" />
      <button
        type="button"
        onClick={onSelect}
        className="min-w-0 flex-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-base font-medium text-foreground">{owner.name}</span>
          <span className="shrink-0 font-mono text-sm text-muted-foreground">@{owner.handle}</span>
        </div>
        <p className="mt-0.5 truncate text-sm font-normal text-muted-foreground">
          {owner.roleLabel}
          {showAgentPath ? (
            <span className="ml-1.5 font-mono text-xs text-muted-foreground/80">{owner.agentPath}</span>
          ) : null}
        </p>
      </button>
      <SwarmStatusPill status={owner.status} />
    </div>
  );
}

function SwarmOwnerTelemetry({ owner }: { owner: SwarmOwner }): React.JSX.Element | null {
  const duration = formatSwarmDuration(owner.elapsedMs);
  const age = owner.updatedAt > 0 ? relativeAge(owner.updatedAt) : "";
  const tokens = owner.usage && owner.usage.totalTokens > 0 ? formatCompactTokens(owner.usage.totalTokens) : null;
  const parts: string[] = [];

  if (owner.model) parts.push(owner.model);
  if (owner.lane) parts.push(`lane: ${owner.lane}`);
  if (owner.destination?.label) parts.push(owner.destination.label);
  if (duration) parts.push(duration);
  if (tokens) parts.push(tokens);

  if (parts.length === 0 && !age) {
    return null;
  }

  return (
    <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
      {parts.length > 0 ? <span className="min-w-0 truncate font-mono">{parts.join(" · ")}</span> : null}
      {age ? <span className="ml-auto shrink-0 font-mono">{age}</span> : null}
    </div>
  );
}

function SwarmOwnerActivitySummary({ owner }: { owner: SwarmOwner }): React.JSX.Element | null {
  if (owner.errorSummary) {
    const isBlocked = owner.status === "blocked";
    return (
      <p
        role="alert"
        className={cn(
          "mt-2 rounded-lg px-2.5 py-1.5 text-sm font-normal ring-1 ring-inset",
          isBlocked
            ? "bg-amber-500/8 text-amber-800 ring-amber-500/20 dark:text-amber-200/90"
            : "bg-muted/40 text-foreground/85 ring-border/60",
        )}
      >
        {owner.errorSummary}
      </p>
    );
  }
  if (owner.latestActivity) {
    return <p className="mt-2 line-clamp-2 text-sm font-normal text-muted-foreground">{owner.latestActivity}</p>;
  }
  return null;
}

function SwarmOwnerIssuesList({
  issues,
  onOpenIssue,
}: {
  issues: SwarmIssue[];
  onOpenIssue: (issueId: string) => void;
}): React.JSX.Element {
  return (
    <div className="mt-2.5 border-t border-border/50 pt-2">
      <div className="mb-1 px-0.5 text-xs font-medium text-muted-foreground">Owned issues ({issues.length})</div>
      <ul className="divide-y divide-border/40">
        {issues.map((issue) => (
          <li key={issue.id}>
            <button
              type="button"
              onClick={() => onOpenIssue(issue.id)}
              className="flex w-full min-w-0 items-center gap-2 rounded-md px-1 py-1.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SwarmIssueStatusIcon status={issue.status} />
              <span className="shrink-0 font-mono text-sm text-muted-foreground">{issue.key}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{issue.title}</span>
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                {issueStatusLabel(issue.status)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SwarmOwnerActions({
  owner,
  showTrace,
  composing,
  canSendMessage,
  canStopOwner,
  interrupting,
  onToggleTrace,
  onFilterBoard,
  onToggleCompose,
  onInterrupt,
}: {
  owner: SwarmOwner;
  showTrace: boolean;
  composing: boolean;
  canSendMessage: boolean;
  canStopOwner: boolean;
  interrupting: boolean;
  onToggleTrace: () => void;
  onFilterBoard: () => void;
  onToggleCompose: () => void;
  onInterrupt: () => void;
}): React.JSX.Element {
  const actionButtonClass =
    "inline-flex h-7 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
      {owner.childThreadId ? (
        <Link
          to="/threads/$threadId"
          params={{ threadId: owner.childThreadId }}
          search={true}
          className={actionButtonClass}
        >
          <ArrowUpRight aria-hidden="true" className="size-3.5" />
          Open thread
        </Link>
      ) : null}

      {owner.trace ? (
        <button type="button" aria-expanded={showTrace} onClick={onToggleTrace} className={actionButtonClass}>
          {showTrace ? (
            <ChevronDown aria-hidden="true" className="size-3.5" />
          ) : (
            <ChevronRight aria-hidden="true" className="size-3.5" />
          )}
          <Terminal aria-hidden="true" className="size-3.5" />
          {showTrace ? "Hide trace" : "Trace"}
        </button>
      ) : null}

      <button type="button" onClick={onFilterBoard} className={actionButtonClass}>
        <MessageSquare aria-hidden="true" className="size-3.5" />
        Board
      </button>

      {canSendMessage ? (
        <button
          type="button"
          aria-expanded={composing}
          onClick={onToggleCompose}
          className={cn(actionButtonClass, composing && "bg-accent/70 text-foreground")}
        >
          <Send aria-hidden="true" className="size-3.5" />
          Message
        </button>
      ) : null}

      {canStopOwner ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={interrupting}
          onClick={onInterrupt}
          className="ml-auto h-7 rounded-md px-2 text-sm text-foreground/80 hover:bg-accent/60 hover:text-foreground"
        >
          <Square aria-hidden="true" className="size-3" />
          {interrupting ? "Stopping…" : "Stop"}
        </Button>
      ) : null}
    </div>
  );
}

function SwarmOwnerMessageComposer({
  handle,
  draft,
  sending,
  onDraftChange,
  onCancel,
  onSubmit,
}: {
  handle: string;
  draft: string;
  sending: boolean;
  onDraftChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}): React.JSX.Element {
  return (
    <div className="mt-2.5 space-y-2 rounded-lg bg-muted/30 p-2 ring-1 ring-border/70">
      <Textarea
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            onSubmit();
          }
        }}
        placeholder={`Send a message to @${handle}…`}
        aria-label={`Message @${handle}`}
        disabled={sending}
        rows={2}
      />
      <div className="flex items-center justify-end gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 rounded-md px-2 text-sm"
          disabled={sending}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="default"
          size="sm"
          className="h-7 rounded-md px-2.5 text-sm"
          disabled={sending || !draft.trim()}
          onClick={onSubmit}
        >
          <Send aria-hidden="true" className="size-3" />
          {sending ? "Sending…" : "Send"}
        </Button>
      </div>
    </div>
  );
}
